"""Bookings, date blocks, the calendar and overlap protection."""

import random
import threading
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_engine
from app.models import AuditLog, CalendarEntry, Unit
from tests.integration.conftest import SignIn, Tenant

pytestmark = pytest.mark.integration

BASE = date.today() + timedelta(days=30)


def day(n: int) -> str:
    return (BASE + timedelta(days=n)).isoformat()


def booking(t: Tenant, start: int, end: int, **extra: Any) -> dict[str, Any]:
    return {
        "property_id": str(t.p1.id),
        "unit_id": str(t.unit1.id),
        "start_date": day(start),
        "end_date": day(end),
        "guest_name": "Test Guest",
        "guests_count": 2,
        "source": "direct",
    } | extra


def block(t: Tenant, start: int, end: int) -> dict[str, Any]:
    keep = ("property_id", "unit_id", "start_date", "end_date")
    return {k: v for k, v in booking(t, start, end).items() if k in keep} | {"reason": "Painting"}


def make(c: TestClient, t: Tenant, start: int, end: int, **extra: Any) -> dict[str, Any]:
    res = c.post("/api/bookings", json=booking(t, start, end, **extra))
    assert res.status_code == 201, res.text
    body: dict[str, Any] = res.json()
    return body


def second_unit(db: Session, t: Tenant, name: str = "102", **extra: Any) -> Unit:
    unit = Unit(business_id=t.business.id, property_id=t.p1.id, name=name, kind="room", **extra)
    db.add(unit)
    db.commit()
    return unit


# --- Overlap protection ---------------------------------------------------------------------


@pytest.mark.parametrize(
    ("start", "end", "ok"),
    [
        (0, 5, False),  # the same dates
        (1, 3, False),  # inside
        (-2, 8, False),  # around
        (-2, 1, False),  # into the start
        (4, 9, False),  # out of the end
        (5, 7, True),  # back-to-back after
        (-2, 0, True),  # back-to-back before
    ],
)
def test_overlap_rules(start: int, end: int, ok: bool, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    first = make(c, a, 0, 5)
    res = c.post("/api/bookings", json=booking(a, start, end))
    assert res.status_code == (201 if ok else 409), res.text
    if not ok:
        assert first["reference"] in res.text and "Test Guest" in res.text
    res = c.post("/api/blocks", json=block(a, start, end))
    assert res.status_code == 409 if not ok else res.status_code in (201, 409)


def test_blocked_dates_stop_bookings_and_the_reverse(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.manager)
    res = c.post("/api/blocks", json=block(a, 0, 5))
    assert res.status_code == 201
    clash = c.post("/api/bookings", json=booking(a, 4, 6))
    assert clash.status_code == 409 and "Painting" in clash.text
    make(c, a, 5, 6)
    assert c.post("/api/blocks", json=block(a, 5, 7)).status_code == 409
    assert c.post(f"/api/blocks/{res.json()['id']}/remove").status_code == 200
    make(c, a, 4, 5)


def test_other_units_are_free(a: Tenant, sign_in: SignIn, db: Session) -> None:
    other = second_unit(db, a)
    c = sign_in(a.owner)
    make(c, a, 0, 5)
    make(c, a, 0, 5, unit_id=str(other.id))


@pytest.mark.parametrize("close", ["cancel", "no-show"])
def test_cancelled_and_no_show_free_the_dates(close: str, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    start = (date.today() - timedelta(days=1) - BASE).days
    first = make(c, a, start, start + 4)
    path = f"/api/bookings/{first['id']}/{close}"
    res = c.post(path, json={"reason": "Plans changed"} if close == "cancel" else None)
    assert res.status_code == 200, res.text
    make(c, a, start, start + 4)
    assert c.post(f"/api/bookings/{first['id']}/cancel", json={}).status_code == 409
    changed = c.patch(f"/api/bookings/{first['id']}", json={"guest_name": "X"})
    assert changed.status_code == 409


def test_no_show_only_from_the_check_in_date(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    first = make(c, a, 0, 2)
    assert c.post(f"/api/bookings/{first['id']}/no-show").status_code == 422


def at_once(n: int, work: Callable[[int], Any]) -> list[Any]:
    gate = threading.Barrier(n)

    def run(i: int) -> Any:
        gate.wait()
        return work(i)

    with ThreadPoolExecutor(n) as pool:
        return list(pool.map(run, range(n)))


def test_same_dates_at_the_same_moment(a: Tenant, sign_in: SignIn, db: Session) -> None:
    """The milestone's acceptance test: exactly one wins, through the API."""
    clients = [sign_in(a.owner), sign_in(a.manager), sign_in(a.reception)] * 4
    for start in (0, 10, 20):

        def book(i: int, start: int = start) -> Any:
            return clients[i].post("/api/bookings", json=booking(a, start, start + 3))

        results = at_once(12, book)
        assert sorted(r.status_code for r in results) == [201] + [409] * 11
    rows = db.scalars(select(CalendarEntry).where(CalendarEntry.unit_id == a.unit1.id)).all()
    assert len(rows) == 3
    assert sorted(r.number or 0 for r in rows) == [1001, 1002, 1003]


def test_random_bookings_blocks_moves_and_cancels_at_once(
    a: Tenant, sign_in: SignIn, db: Session
) -> None:
    other = second_unit(db, a)
    units = [str(a.unit1.id), str(other.id)]
    clients = [sign_in(a.owner) for _ in range(8)]

    def work(i: int) -> list[int]:
        rng = random.Random(i)  # noqa: S311
        seen = []
        mine: list[str] = []
        for _ in range(12):
            start = rng.randrange(12)
            end = start + rng.randrange(1, 5)
            unit = rng.choice(units)
            kind = rng.random()
            if kind < 0.5 or not mine:
                res = clients[i].post("/api/bookings", json=booking(a, start, end, unit_id=unit))
                if res.status_code == 201:
                    mine.append(res.json()["id"])
            elif kind < 0.6:
                res = clients[i].post("/api/blocks", json=block(a, start, end) | {"unit_id": unit})
            elif kind < 0.9:
                body = {"unit_id": unit, "start_date": day(start), "end_date": day(end)}
                res = clients[i].patch(f"/api/bookings/{rng.choice(mine)}", json=body)
            else:
                res = clients[i].post(f"/api/bookings/{mine.pop()}/cancel", json={})
            seen.append(res.status_code)
        return seen

    codes = {code for result in at_once(8, work) for code in result}
    # No server errors, so no deadlocks either.
    assert codes <= {200, 201, 409}
    overlaps = db.execute(
        text(
            "SELECT count(*) FROM calendar_entries x JOIN calendar_entries y "
            "ON x.unit_id = y.unit_id AND x.id < y.id "
            "AND x.start_date < y.end_date AND y.start_date < x.end_date "
            "WHERE x.business_id = :b AND x.status = 'confirmed' AND y.status = 'confirmed'"
        ),
        {"b": a.business.id},
    ).scalar()
    assert overlaps == 0


def entry(t: Tenant, start: int, end: int, **extra: Any) -> CalendarEntry:
    values: dict[str, Any] = {
        "business_id": t.business.id,
        "property_id": t.p1.id,
        "unit_id": t.unit1.id,
        "kind": "block",
        "reason": "Test",
        "start_date": BASE + timedelta(days=start),
        "end_date": BASE + timedelta(days=end),
    }
    return CalendarEntry(**(values | extra))


def test_database_itself_refuses_overlaps_without_the_app(a: Tenant, db: Session) -> None:
    """Twelve writers that skip every check in the code."""

    def write(i: int) -> bool:
        with Session(get_engine()) as own:
            own.add(entry(a, i % 3, 3 + i % 3))
            try:
                own.commit()
            except DBAPIError:
                return False
            return True

    assert at_once(12, write).count(True) == 1


def test_database_refuses_bad_rows(a: Tenant, b: Tenant, db: Session) -> None:
    bad = [
        entry(a, 3, 3),
        entry(a, 3, 1),
        entry(a, 0, 1, reason=None),
        entry(a, 0, 1, kind="booking"),
        entry(a, 0, 1, kind="import"),
        entry(a, 0, 1, overlapping=True),
        entry(a, 0, 1, status="checked_in"),
        entry(a, 0, 1, unit_id=b.unit1.id),
        entry(a, 0, 1, unit_id=a.unit2.id),
        entry(a, 0, 1, business_id=b.business.id),
    ]
    for row in bad:
        db.add(row)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()


def test_moving_a_booking_checks_the_new_place(a: Tenant, sign_in: SignIn, db: Session) -> None:
    other = second_unit(db, a)
    c = sign_in(a.owner)
    first, second = make(c, a, 0, 3), make(c, a, 3, 6)
    path = f"/api/bookings/{first['id']}"
    assert c.patch(path, json={"end_date": day(4)}).status_code == 409
    assert c.patch(path, json={"start_date": day(1), "end_date": day(3)}).status_code == 200
    assert c.patch(path, json={"end_date": day(1)}).status_code == 422
    assert c.patch(path, json={"unit_id": str(other.id), "end_date": day(9)}).status_code == 200
    back = c.patch(path, json={"unit_id": str(a.unit1.id)})
    assert back.status_code == 409 and second["reference"] in back.text


def test_moving_between_properties_keeps_them_consistent(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    path = f"/api/bookings/{make(c, a, 0, 3)['id']}"
    assert c.patch(path, json={"property_id": str(a.p2.id)}).status_code == 422
    assert c.patch(path, json={"unit_id": str(a.unit2.id)}).status_code == 404
    both = {"property_id": str(a.p2.id), "unit_id": str(a.unit2.id)}
    assert c.patch(path, json=both).json()["property_id"] == str(a.p2.id)
    m = sign_in(a.manager)
    mine = f"/api/bookings/{make(m, a, 0, 3)['id']}"
    assert m.patch(mine, json=both).status_code == 404


# --- Input ----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "extra",
    [
        {"guests_count": 0},
        {"guests_count": True},
        {"guest_name": " "},
        {"guest_phone": "123"},
        {"source": "unknown"},
        {"total_amount": "-1"},
        {"total_amount": "1.234"},
        {"start_date": "2026-02-30"},
        {"start_date": "0001-01-01"},
        {"end_date": day(0)},
        {"end_date": day(-1)},
        {"end_date": day(400)},
        {"start_date": day(800), "end_date": day(801)},
        {"status": "checked_in"},
        {"number": 5},
    ],
)
def test_bad_bookings_are_refused(extra: dict[str, Any], a: Tenant, sign_in: SignIn) -> None:
    res = sign_in(a.owner).post("/api/bookings", json=booking(a, 0, 3) | extra)
    assert res.status_code == 422, res.text


def test_required_fields_cannot_be_emptied(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    path = f"/api/bookings/{make(c, a, 0, 3, guest_phone='9876543210', notes='x')['id']}"
    for field in ("guest_name", "guests_count", "source", "start_date", "unit_id"):
        assert c.patch(path, json={field: None}).status_code == 422
    res = c.patch(path, json={"guest_phone": None, "notes": None, "total_amount": None})
    assert res.status_code == 200 and res.json()["guest_phone"] is None


def test_inactive_places_take_no_new_dates(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    unit = f"/api/properties/{a.p1.id}/units/{a.unit1.id}"
    assert c.patch(unit, json={"is_active": False}).status_code == 200
    assert c.post("/api/bookings", json=booking(a, 0, 3)).status_code == 422
    assert c.post("/api/blocks", json=block(a, 0, 3)).status_code == 422


def test_cannot_deactivate_while_bookings_remain(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    first = make(c, a, 0, 3)
    unit = f"/api/properties/{a.p1.id}/units/{a.unit1.id}"
    for path in (unit, f"/api/properties/{a.p1.id}"):
        res = c.patch(path, json={"is_active": False})
        assert res.status_code == 409 and "1 booking" in res.text
    assert c.post(f"/api/bookings/{first['id']}/cancel", json={}).status_code == 200
    assert c.patch(unit, json={"is_active": False}).status_code == 200


# --- Roles ----------------------------------------------------------------------------------


def test_reception_has_limited_edits(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.reception)
    first = make(c, a, 0, 3, total_amount="5000")
    path = f"/api/bookings/{first['id']}"
    ok = {"guest_name": "New", "guest_phone": "9876543210", "guests_count": 1, "notes": "Late"}
    assert c.patch(path, json=ok).status_code == 200
    for body in (
        {"total_amount": "1"},
        {"total_amount": None},
        {"start_date": day(1)},
        {"end_date": day(2)},
        {"unit_id": str(a.unit1.id)},
        {"source": "airbnb"},
        {"guest_name": "Sneaky", "total_amount": "1"},
    ):
        assert c.patch(path, json=body).status_code == 403, body
    assert c.post(f"{path}/cancel", json={}).status_code == 403
    assert c.post(f"{path}/no-show").status_code == 403
    assert c.post("/api/blocks", json=block(a, 5, 6)).status_code == 403
    now = c.get(path).json()
    assert (now["guest_name"], now["total_amount"], now["status"]) == (
        "New",
        "5000.00",
        "confirmed",
    )


@pytest.mark.parametrize("role", ["manager", "reception"])
def test_other_properties_and_businesses_stay_hidden(
    role: str, a: Tenant, b: Tenant, sign_in: SignIn
) -> None:
    o = sign_in(a.owner)
    hidden = make(o, a, 0, 3, property_id=str(a.p2.id), unit_id=str(a.unit2.id))
    foreign = make(sign_in(b.owner), b, 0, 3)
    c = sign_in(a.user(role))
    mine = make(c, a, 0, 3)
    for other in (hidden, foreign):
        path = f"/api/bookings/{other['id']}"
        assert c.get(path).status_code == 404
        assert c.get(f"{path}/history").status_code == 404
        assert c.patch(path, json={"guest_name": "X"}).status_code == 404
        assert c.post(f"{path}/cancel", json={}).status_code == (404 if role == "manager" else 403)
    for url in (f"/api/calendar?start={day(0)}", "/api/bookings", "/api/bookings?q=Test"):
        body = c.get(url).json()
        rows = body.get("entries", body.get("bookings"))
        assert [r["id"] for r in rows] == [mine["id"]]
    for t, prop in ((a, a.p2), (b, b.p1)):
        span = f"start={day(0)}&end={day(2)}"
        assert c.get(f"/api/availability?property_id={prop.id}&{span}").status_code == 404
        assert c.get(f"/api/calendar?start={day(0)}&property_id={prop.id}").status_code == 404
        unit = a.unit2 if prop is a.p2 else t.unit1
        place = {"property_id": str(prop.id), "unit_id": str(unit.id)}
        assert c.post("/api/bookings", json=booking(a, 9, 10) | place).status_code == 404
    # A unit of another business with a property of this one.
    mixed = booking(a, 9, 10, unit_id=str(b.unit1.id))
    assert c.post("/api/bookings", json=mixed).status_code == 404
    # Locking a unit of another business must not help either.
    moved = o.patch(f"/api/bookings/{mine['id']}", json={"unit_id": str(b.unit1.id)})
    assert moved.status_code == 404


def test_inactive_units_stay_hidden_from_reception(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.owner)
    first = make(c, a, 0, 3)
    db.execute(text("UPDATE units SET is_active = false WHERE id = :id"), {"id": a.unit1.id})
    db.commit()
    for role, count in (("manager", 1), ("reception", 0)):
        s = sign_in(a.user(role))
        assert len(s.get(f"/api/calendar?start={day(0)}").json()["entries"]) == count
        assert s.get(f"/api/bookings/{first['id']}").status_code == (200 if count else 404)


# --- Finding, figures and history -----------------------------------------------------------


def test_search_by_name_phone_and_reference(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    one = make(c, a, 0, 1, guest_name="Asha 100% Rao", guest_phone="98765 43210")
    two = make(c, a, 1, 2, guest_name="Bela", guest_phone="+91 91234 56789")
    c.post(f"/api/bookings/{two['id']}/cancel", json={})

    def found(q: str) -> set[str]:
        res = c.get("/api/bookings", params={"q": q})
        assert res.status_code == 200
        return {r["id"] for r in res.json()["bookings"]}

    assert found("asha") == {one["id"]}
    assert found("98765") == {one["id"]}
    assert found("+91 98765-43210") == {one["id"]}
    assert found("09123456789") == {two["id"]}
    assert found(two["reference"].lower()) == {two["id"]}
    assert found(two["reference"][3:]) == {two["id"]}
    assert found("100%") == {one["id"]}
    assert found("%") == {one["id"]}  # only the name that holds a real percent sign
    for nothing in ("zzz", "'; drop table units;--"):
        assert found(nothing) == set()
    assert found("\x00") == {one["id"]}  # same as an empty search: the upcoming list
    assert found("_") == set()


def test_tabs_and_paging(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.owner)
    for i in range(53):
        make(c, a, i, i + 1)
    page = c.get("/api/bookings").json()
    assert len(page["bookings"]) == 50 and page["more"]
    rest = c.get("/api/bookings?offset=50").json()
    assert len(rest["bookings"]) == 3 and not rest["more"]
    starts = [r["start_date"] for r in page["bookings"] + rest["bookings"]]
    assert starts == sorted(starts)
    assert c.get("/api/bookings?tab=cancelled").json()["bookings"] == []
    assert c.get("/api/bookings?tab=other").status_code == 422


def test_calendar_shows_what_touches_the_window(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    make(c, a, 0, 2)
    inside = [make(c, a, 2, 5), make(c, a, 9, 12)]
    make(c, a, 14, 16)
    res = c.get(f"/api/calendar?start={day(4)}&days=10").json()
    assert [e["id"] for e in res["entries"]] == [e["id"] for e in inside]
    assert c.get(f"/api/calendar?start={day(0)}&days=63").status_code == 422
    assert c.get("/api/calendar?start=9999-12-31").status_code == 422


def test_availability(a: Tenant, sign_in: SignIn, db: Session) -> None:
    other = second_unit(db, a)
    second_unit(db, a, "103", is_active=False)
    c = sign_in(a.reception)
    make(c, a, 0, 3)

    def free(start: int, end: int) -> list[str]:
        span = f"start={day(start)}&end={day(end)}"
        res = c.get(f"/api/availability?property_id={a.p1.id}&{span}")
        assert res.status_code == 200
        return [u["name"] for u in res.json()]

    assert free(0, 1) == ["102"] and free(3, 4) == ["101", "102"] and free(-1, 9) == ["102"]
    assert other.name == "102"


def test_overview_figures_are_real(a: Tenant, sign_in: SignIn, db: Session) -> None:
    today = date.today()
    c = sign_in(a.owner)
    offset = (today - BASE).days
    leaving = make(c, a, offset - 2, offset)
    arriving = make(c, a, offset, offset + 2)
    cancelled = make(c, a, offset + 5, offset + 6)
    c.post(f"/api/bookings/{cancelled['id']}/cancel", json={})
    make(c, a, offset + 8, offset + 9)
    body = c.get("/api/bookings/summary").json()
    assert [e["id"] for e in body["arrivals"]] == [arriving["id"]]
    assert [e["id"] for e in body["departures"]] == [leaving["id"]]
    assert body["open_bookings"] == 3


def test_every_change_is_in_the_history(a: Tenant, sign_in: SignIn, db: Session) -> None:
    other = second_unit(db, a)
    c = sign_in(a.manager)
    first = make(c, a, 0, 3, guest_phone="9876543210", notes="Gate code 4471", total_amount="5000")
    path = f"/api/bookings/{first['id']}"
    c.patch(path, json={"total_amount": "4500", "guest_name": "Someone Else"})
    c.patch(path, json={"total_amount": "4500"})  # nothing changed, so nothing logged
    c.patch(path, json={"unit_id": str(other.id)})
    c.post(f"{path}/cancel", json={"reason": "Guest called from 9876543210"})
    rows = sign_in(a.reception).get(f"{path}/history").json()
    assert [r["action"] for r in rows] == [
        "booking.cancelled",
        "booking.updated",
        "booking.updated",
        "booking.created",
    ]
    assert rows[0]["details"]["status"] == ["confirmed", "cancelled"]
    assert rows[1]["details"]["moved"] == ["101", "102"]
    assert rows[2]["details"] == {"total_amount": ["5000.00", "4500"], "guest_name": "changed"}
    assert all(r["actor_name"] == "Test manager" for r in rows)
    logged = str(
        db.scalars(
            select(AuditLog.details).where(AuditLog.entity_id == uuid.UUID(first["id"]))
        ).all()
    )
    for private in ("9876543210", "4471", "Test Guest", "Someone Else"):
        assert private not in logged
    log = sign_in(a.owner).get("/api/audit").json()
    entry_row = next(r for r in log if r["action"] == "booking.cancelled")
    assert entry_row["subject"] == f"{a.p1.name} · 102 · {first['reference']}"


def test_refused_booking_leaves_no_trace(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.owner)
    make(c, a, 0, 3)
    assert c.post("/api/bookings", json=booking(a, 1, 2)).status_code == 409
    made = make(c, a, 3, 4)
    assert made["reference"] == "LV-1002"  # a refused booking uses no number
    count = db.scalars(
        select(AuditLog).where(
            AuditLog.business_id == a.business.id, AuditLog.action == "booking.created"
        )
    ).all()
    assert len(count) == 2


def test_numbers_are_separate_for_each_business(a: Tenant, b: Tenant, sign_in: SignIn) -> None:
    assert make(sign_in(a.owner), a, 0, 1)["reference"] == "LV-1001"
    assert make(sign_in(b.owner), b, 0, 1)["reference"] == "LV-1001"
