"""Stays entered late (owner decision 2026-12-10): up to two years back, kept out of Upcoming,
with the time of entry recorded apart from the stay dates. Overlap rules are unchanged."""

import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog
from tests.integration.conftest import SignIn, Tenant

pytestmark = pytest.mark.integration

TODAY = date.today()


def on(n: int) -> str:
    return (TODAY + timedelta(days=n)).isoformat()


def book(c: TestClient, t: Tenant, start: int, end: int, *, expect: int = 201, **extra: Any) -> Any:
    body = {
        "property_id": str(t.p1.id),
        "unit_id": str(t.unit1.id),
        "start_date": on(start),
        "end_date": on(end),
        "guest_name": "Late Guest",
        "guests_count": 2,
        "source": "direct",
    } | extra
    res = c.post("/api/bookings", json=body)
    assert res.status_code == expect, res.text
    return res.json()


def tab(c: TestClient, name: str) -> set[str]:
    res = c.get("/api/bookings", params={"tab": name})
    assert res.status_code == 200, res.text
    return {b["id"] for b in res.json()["bookings"]}


@pytest.mark.parametrize(
    ("start", "end", "ok"),
    [
        (-730, -728, True),  # two years back: the limit
        (-731, -729, False),
        (-10, -7, True),  # a past stay
        (-2, 1, True),  # already arrived, still here
        (0, 2, True),  # today
        (5, 8, True),  # future
        (730, 731, True),
        (731, 732, False),
        (-3, -3, False),  # check-out must be after check-in
        (-3, -5, False),
    ],
)
def test_date_window(start: int, end: int, ok: bool, a: Tenant, sign_in: SignIn) -> None:
    book(sign_in(a.owner), a, start, end, expect=201 if ok else 422)


def test_past_stays_are_not_upcoming(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    past = book(c, a, -10, -7)["id"]
    ends_today = book(c, a, -3, 0)["id"]
    arrives_today = book(c, a, 0, 2)["id"]
    future = book(c, a, 5, 6)["id"]
    # Already arrived, still here (another unit).
    staying = book(c, a, -1, 2, property_id=str(a.p2.id), unit_id=str(a.unit2.id))["id"]
    assert tab(c, "upcoming") == {ends_today, arrives_today, staying, future}
    assert tab(c, "completed") == {past}
    # Search still finds every one of them.
    assert len(c.get("/api/bookings", params={"q": "Late Guest"}).json()["bookings"]) == 5
    # The open-bookings figure counts only stays not yet over (leaving today still counts).
    assert c.get("/api/bookings/summary").json()["open_bookings"] == 4
    # Reception can enter a late stay too, and sees it with past stays.
    desk = sign_in(a.reception)
    late = book(desk, a, -40, -38)["id"]
    assert late in tab(desk, "completed") and late not in tab(desk, "upcoming")


def test_overlaps_are_refused_in_the_past_too(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    book(c, a, -10, -7)
    res = book(c, a, -8, -6, expect=409)
    assert "overlap" in res["detail"]
    book(c, a, -7, -5)  # leaves the day the next guest arrives
    book(c, a, -12, -10)
    # A unit taken in the past is shown as taken, not as "in the past".
    free = c.get(
        "/api/availability",
        params={"property_id": str(a.p1.id), "start": on(-9), "end": on(-8)},
    ).json()
    assert free == []
    free = c.get(
        "/api/availability",
        params={"property_id": str(a.p1.id), "start": on(-20), "end": on(-18)},
    ).json()
    assert [u["id"] for u in free] == [str(a.unit1.id)]


def test_editing_dates_of_a_past_stay(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    path = f"/api/bookings/{book(c, a, -10, -7)['id']}"
    book(c, a, -20, -15)
    moved = c.patch(path, json={"start_date": on(-12), "end_date": on(-9)})
    assert moved.status_code == 200, moved.text
    assert (moved.json()["start_date"], moved.json()["end_date"]) == (on(-12), on(-9))
    assert c.patch(path, json={"start_date": on(-16)}).status_code == 409  # overlaps
    assert c.patch(path, json={"end_date": on(-12)}).status_code == 422  # not after check-in
    assert c.patch(path, json={"start_date": on(-740)}).status_code == 422  # beyond two years
    # A stay moved into the future goes back to Upcoming.
    assert c.patch(path, json={"start_date": on(3), "end_date": on(4)}).status_code == 200
    assert path.rsplit("/", 1)[1] in tab(c, "upcoming")


def test_time_of_entry_is_kept_apart_from_stay_dates(
    a: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.owner)
    before = datetime.now(UTC)
    late = book(c, a, -30, -28)
    on_time = book(c, a, 1, 2)
    after = datetime.now(UTC)
    for made in (late, on_time):
        entered = datetime.fromisoformat(made["created_at"])
        assert before - timedelta(seconds=5) <= entered <= after + timedelta(seconds=5)
    assert late["start_date"] == on(-30)
    logs = {
        str(log.entity_id): log
        for log in db.scalars(
            select(AuditLog).where(
                AuditLog.action == "booking.created",
                AuditLog.entity_id.in_([uuid.UUID(late["id"]), uuid.UUID(on_time["id"])]),
            )
        )
    }
    assert logs[late["id"]].details["entered_late"] is True
    assert logs[late["id"]].details["start_date"] == on(-30)
    assert logs[on_time["id"]].details["entered_late"] is False
    assert logs[late["id"]].created_at.date() >= TODAY - timedelta(days=1)


def test_money_on_a_past_stay(a: Tenant, sign_in: SignIn) -> None:
    """Paid on its own date, separate from the stay and from when it was entered."""
    c = sign_in(a.owner)
    bid = book(c, a, -20, -18, total_amount="4000")["id"]
    assert bid in tab(c, "due")
    body = {"amount": "4000", "mode": "cash", "paid_on": on(-19), "client_key": str(uuid.uuid4())}
    res = c.post(f"/api/bookings/{bid}/payments", json=body)
    assert res.status_code == 201, res.text
    assert res.json()["payments"][0]["paid_on"] == on(-19)
    assert bid not in tab(c, "due")
