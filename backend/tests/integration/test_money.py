"""Milestone 4B: payments, channel payouts, commissions, expenses and today's money."""

import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import AuditLog, Expense, Payment
from tests.integration.conftest import SignIn, Tenant
from tests.integration.test_bookings import at_once, make

pytestmark = pytest.mark.integration

TODAY = date.today().isoformat()


def pay(
    c: TestClient, booking_id: str, amount: str, *, expect: int = 201, **extra: Any
) -> dict[str, Any]:
    body = {"amount": amount, "mode": "upi", "client_key": str(uuid.uuid4())} | extra
    res = c.post(f"/api/bookings/{booking_id}/payments", json=body)
    assert res.status_code == expect, res.text
    out: dict[str, Any] = res.json()
    return out


def spend(c: TestClient, t: Tenant, amount: str, *, expect: int = 201, **extra: Any) -> Any:
    body = {
        "property_id": str(t.p1.id),
        "category": "laundry",
        "amount": amount,
        "mode": "cash",
        "client_key": str(uuid.uuid4()),
    } | extra
    res = c.post("/api/expenses", json=body)
    assert res.status_code == expect, res.text
    return res.json()


def money(c: TestClient, booking_id: str) -> dict[str, Any]:
    res = c.get(f"/api/bookings/{booking_id}/money")
    assert res.status_code == 200, res.text
    out: dict[str, Any] = res.json()
    return out


def figures(m: dict[str, Any]) -> tuple[str | None, ...]:
    return (m["total"], m["received"], m["balance"], m["commission"], m["net"])


# --- Booking amount, gross received, balance and net stay separate ---------------------------


def test_partial_and_multiple_guest_payments(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    bid = make(c, a, 0, 2, total_amount="5000")["id"]
    assert figures(money(c, bid)) == ("5000.00", "0.00", "5000.00", "0.00", "0.00")
    pay(c, bid, "1500", mode="upi", reference="UPI-111")  # advance
    pay(c, bid, "2000", mode="cash")
    m = money(c, bid)
    assert figures(m) == ("5000.00", "3500.00", "1500.00", "0.00", "3500.00")
    assert [p["amount"] for p in m["payments"]] == ["2000.00", "1500.00"]
    assert m["payments"][1]["recorded_by_name"] == "Test owner"
    # The booking itself, the list and the balance-due tab agree.
    assert c.get(f"/api/bookings/{bid}").json()["balance"] == "1500.00"
    due = c.get("/api/bookings", params={"tab": "due"}).json()["bookings"]
    assert [(b["id"], b["received"], b["balance"]) for b in due] == [(bid, "3500.00", "1500.00")]
    # Same amount as the advance on the same day: asked to confirm, then saved.
    pay(c, bid, "1500", expect=409)
    pay(c, bid, "1500", allow_duplicate=True)
    assert money(c, bid)["balance"] == "0.00"
    assert c.get("/api/bookings", params={"tab": "due"}).json()["bookings"] == []


def test_channel_payout_keeps_commission_apart(a: Tenant, sign_in: SignIn) -> None:
    """Airbnb collects 5000 from the guest, keeps 750 and pays 4250."""
    c = sign_in(a.owner)
    bid = make(c, a, 0, 2, total_amount="5000", source="airbnb")["id"]
    m = pay(c, bid, "4250", kind="channel", deducted="750", mode="bank")
    assert figures(m) == ("5000.00", "5000.00", "0.00", "750.00", "4250.00")
    assert m["payments"][0]["party"] == "Airbnb"
    assert m["payments"][0]["deducted"] == "750.00"


def test_commission_paid_separately(a: Tenant, sign_in: SignIn) -> None:
    """Guest pays the property in full; the business pays an agent 500 afterwards."""
    c = sign_in(a.owner)
    bid = make(c, a, 0, 2, total_amount="5000")["id"]
    pay(c, bid, "5000", mode="cash")
    m = pay(c, bid, "500", kind="commission", party="Sharma Travels", mode="bank")
    # The guest owes nothing; commission lowers only what the business keeps.
    assert figures(m) == ("5000.00", "5000.00", "0.00", "500.00", "4500.00")
    pay(c, bid, "500", kind="commission", expect=422)  # no party and not a channel booking
    pay(c, bid, "4501", kind="commission", party="X", expect=422)  # more than the booking


def test_no_overpayment(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    bid = make(c, a, 0, 2, total_amount="3000")["id"]
    res = pay(c, bid, "3000.01", expect=422)
    assert "₹3,000.00" in res["detail"]
    pay(c, bid, "2000", kind="channel", deducted="1000.01", party="Agoda", expect=422)
    pay(c, bid, "3000")
    pay(c, bid, "1", expect=422)
    # Without a booking amount there is no balance to check against.
    open_ = make(c, a, 5, 6)["id"]
    m = pay(c, open_, "999")
    assert (m["total"], m["balance"], m["received"]) == (None, None, "999.00")


@pytest.mark.parametrize(
    "extra",
    [
        {"amount": "0"},
        {"amount": "-5"},
        {"amount": "1.234"},
        {"amount": "10000000.01"},
        {"mode": "cheque"},
        {"kind": "refund"},
        {"deducted": "5"},  # only channel payouts keep commission back
        {"paid_on": (date.today() + timedelta(days=2)).isoformat()},
        {"paid_on": (date.today() - timedelta(days=400)).isoformat()},
        {"reference": "x" * 81},
        {"client_key": "not-a-uuid"},
        {"recorded_by": str(uuid.uuid4())},
    ],
)
def test_bad_payments_are_refused(extra: dict[str, Any], a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    bid = make(c, a, 0, 2, total_amount="5000")["id"]
    body = {"amount": "100", "mode": "upi", "client_key": str(uuid.uuid4())} | extra
    assert c.post(f"/api/bookings/{bid}/payments", json=body).status_code == 422
    assert money(c, bid)["payments"] == []


# --- No duplicate entries --------------------------------------------------------------------


def test_same_form_sent_twice_is_saved_once(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.reception)
    bid = make(c, a, 0, 2, total_amount="5000")["id"]
    key = str(uuid.uuid4())
    first = pay(c, bid, "1000", client_key=key)
    again = pay(c, bid, "1000", client_key=key)
    assert first == again
    pay(c, bid, "999", client_key=key, expect=409)
    rows = db.scalars(select(Payment).where(Payment.client_key == uuid.UUID(key))).all()
    assert len(rows) == 1


def test_double_tap_at_the_same_moment(a: Tenant, sign_in: SignIn, db: Session) -> None:
    clients = [sign_in(a.owner) for _ in range(6)]
    bid = make(clients[0], a, 0, 2, total_amount="5000")["id"]
    key = str(uuid.uuid4())
    body = {"amount": "1000", "mode": "upi", "client_key": key}
    results = at_once(6, lambda i: clients[i].post(f"/api/bookings/{bid}/payments", json=body))
    assert {r.status_code for r in results} == {201}
    assert len(db.scalars(select(Payment).where(Payment.booking_id == uuid.UUID(bid))).all()) == 1


def test_balance_cannot_be_overtaken_by_two_people_at_once(
    a: Tenant, sign_in: SignIn, db: Session
) -> None:
    clients = [sign_in(a.owner), sign_in(a.manager), sign_in(a.reception)] * 2
    bid = make(clients[0], a, 0, 2, total_amount="3000")["id"]

    def record(i: int) -> Any:
        body = {"amount": "2000", "mode": "upi", "client_key": str(uuid.uuid4())}
        return clients[i].post(f"/api/bookings/{bid}/payments", json=body)

    results = at_once(6, record)
    assert sorted(r.status_code for r in results) == [201] + [422] * 5
    assert money(clients[0], bid)["received"] == "2000.00"


def test_possible_duplicate_needs_a_second_yes(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    bid = make(c, a, 0, 2, total_amount="5000")["id"]
    pay(c, bid, "1000")
    res = pay(c, bid, "1000", expect=409)
    assert res["detail"]["code"] == "possible_duplicate"
    assert "LV-" in res["detail"]["message"]
    pay(c, bid, "1000", allow_duplicate=True)
    pay(c, bid, "1200")  # a different amount is not a duplicate
    assert money(c, bid)["received"] == "3200.00"


# --- Voiding and the audit trail -------------------------------------------------------------


def test_void_keeps_the_entry_and_leaves_the_totals(
    a: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.manager)
    bid = make(c, a, 0, 2, total_amount="5000")["id"]
    pid = pay(c, bid, "1000")["payments"][0]["id"]
    assert c.post(f"/api/payments/{pid}/void", json={}).status_code == 422  # reason needed
    m = c.post(f"/api/payments/{pid}/void", json={"reason": "Wrong booking"}).json()
    assert (m["received"], m["balance"]) == ("0.00", "5000.00")
    voided = m["payments"][0]
    assert (voided["void_reason"], voided["voided_by_name"]) == ("Wrong booking", "Test manager")
    assert c.post(f"/api/payments/{pid}/void", json={"reason": "again"}).status_code == 409
    # The same amount may now be recorded again without a duplicate warning.
    pay(c, bid, "1000")
    actions = db.scalars(
        select(AuditLog.action).where(AuditLog.entity_id == uuid.UUID(pid)).order_by(AuditLog.id)
    ).all()
    assert actions == ["payment.recorded", "payment.voided"]
    history = c.get(f"/api/bookings/{bid}/history").json()
    assert [h["action"] for h in history][:3] == [
        "payment.recorded",
        "payment.voided",
        "payment.recorded",
    ]
    assert history[1]["details"]["amount"] == "1000.00"
    assert history[1]["details"]["kind"] == "guest"


def test_database_refuses_bad_money_rows(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.owner)
    bid = make(c, a, 0, 2, total_amount="5000")["id"]
    pay(c, bid, "100")
    pid = db.scalar(select(Payment.id).where(Payment.booking_id == uuid.UUID(bid)))
    for sql in (
        "UPDATE payments SET amount = 0 WHERE id = :id",
        "UPDATE payments SET deducted = 5 WHERE id = :id",  # a guest payment
        "UPDATE payments SET voided_at = now() WHERE id = :id",  # no who or why
        "UPDATE payments SET mode = 'cheque' WHERE id = :id",
        "UPDATE payments SET recorded_by = :other WHERE id = :id",  # another business's user
    ):
        with pytest.raises(IntegrityError):
            db.execute(text(sql), {"id": pid, "other": str(uuid.uuid4())})
            db.flush()
        db.rollback()


# --- Who may do what, and where ---------------------------------------------------------------


def test_reception_records_guest_money_only(a: Tenant, sign_in: SignIn) -> None:
    owner, desk = sign_in(a.owner), sign_in(a.reception)
    bid = make(owner, a, 0, 2, total_amount="5000", source="makemytrip")["id"]
    pay(owner, bid, "2550", kind="channel", deducted="450")
    pay(owner, bid, "100", kind="commission", party="Agent")
    pay(desk, bid, "1000", mode="cash")
    pay(desk, bid, "500", kind="channel", expect=403)
    pay(desk, bid, "50", kind="commission", party="X", expect=403)
    m = money(desk, bid)
    # Reception sees the balance, never commissions or what the business keeps.
    assert figures(m) == ("5000.00", "4000.00", "1000.00", None, None)
    assert [(p["kind"], p["amount"], p["deducted"]) for p in m["payments"]] == [
        ("guest", "1000.00", None),
        ("channel", "3000.00", None),
    ]
    history = desk.get(f"/api/bookings/{bid}/history").json()
    assert [h["details"].get("kind") for h in history if h["action"].startswith("payment")] == [
        "guest"
    ]
    pid = m["payments"][0]["id"]
    assert desk.post(f"/api/payments/{pid}/void", json={"reason": "x"}).status_code == 403
    for path in ("/api/money/today", f"/api/payments?start={TODAY}&end={TODAY}"):
        assert desk.get(path).status_code == 403
    spend(desk, a, "100", expect=403)
    assert desk.get(f"/api/expenses?start={TODAY}&end={TODAY}").status_code == 403


def test_housekeeping_has_no_money(a: Tenant, sign_in: SignIn) -> None:
    owner, hk = sign_in(a.owner), sign_in(a.housekeeping)
    bid = make(owner, a, 0, 2, total_amount="5000")["id"]
    pay(hk, bid, "100", expect=403)
    assert hk.get(f"/api/bookings/{bid}/money").status_code == 403
    assert hk.get("/api/money/today").status_code == 403
    spend(hk, a, "100", expect=403)


def test_other_properties_and_businesses_stay_hidden(a: Tenant, b: Tenant, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    # A booking in p2, where the manager and reception are not assigned.
    away = make(
        owner, a, 0, 2, total_amount="5000", property_id=str(a.p2.id), unit_id=str(a.unit2.id)
    )["id"]
    pid = pay(owner, away, "100")["payments"][0]["id"]
    eid = spend(owner, a, "70", property_id=str(a.p2.id))["id"]
    for role in ("manager", "reception"):
        c = sign_in(a.user(role))
        pay(c, away, "100", expect=404)
        assert c.get(f"/api/bookings/{away}/money").status_code == 404
    m = sign_in(a.manager)
    assert m.post(f"/api/payments/{pid}/void", json={"reason": "x"}).status_code == 404
    assert m.post(f"/api/expenses/{eid}/void", json={"reason": "x"}).status_code == 404
    spend(m, a, "70", property_id=str(a.p2.id), expect=404)
    period = {"start": TODAY, "end": TODAY}
    assert m.get("/api/payments", params=period).json()["payments"] == []
    assert m.get("/api/expenses", params=period).json()["expenses"] == []
    assert m.get("/api/payments", params=period | {"property_id": str(a.p2.id)}).status_code == 404
    # Another business sees nothing and can change nothing.
    other = sign_in(b.owner)
    pay(other, away, "100", expect=404)
    assert other.get(f"/api/bookings/{away}/money").status_code == 404
    assert other.post(f"/api/payments/{pid}/void", json={"reason": "x"}).status_code == 404
    assert other.post(f"/api/expenses/{eid}/void", json={"reason": "x"}).status_code == 404
    spend(other, a, "70", expect=404)
    assert other.get("/api/payments", params=period).json()["payments"] == []
    assert other.get("/api/money/today").json()["money_in"] == "0.00"


def test_money_follows_a_booking_moved_to_another_property(
    a: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.owner)
    bid = make(c, a, 0, 2, total_amount="5000")["id"]
    pay(c, bid, "700")
    moved = {"property_id": str(a.p2.id), "unit_id": str(a.unit2.id)}
    assert c.patch(f"/api/bookings/{bid}", json=moved).status_code == 200
    db.expire_all()
    row = db.scalar(select(Payment).where(Payment.booking_id == uuid.UUID(bid)))
    assert row is not None and row.property_id == a.p2.id


# --- Expenses ---------------------------------------------------------------------------------


def test_expenses(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.manager)
    key = str(uuid.uuid4())
    first = spend(c, a, "450", client_key=key, note="Bedsheets")
    assert (first["spent_on"], first["created_by_name"]) == (TODAY, "Test manager")
    assert spend(c, a, "450", client_key=key) == first  # sent twice, saved once
    res = spend(c, a, "450", expect=409)
    assert res["detail"]["code"] == "possible_duplicate"
    spend(c, a, "450", allow_duplicate=True)
    spend(c, a, "120", category="utilities", mode="upi")
    spend(c, a, "1", spent_on=(date.today() + timedelta(days=1)).isoformat(), expect=422)
    spend(c, a, "1", category="commission", expect=422)  # commissions belong on bookings
    period = {"start": TODAY, "end": TODAY}
    page = c.get("/api/expenses", params=period).json()
    assert (page["total"], len(page["expenses"])) == ("1020.00", 3)
    voided = c.post(f"/api/expenses/{first['id']}/void", json={"reason": "Typed twice"}).json()
    assert voided["void_reason"] == "Typed twice"
    page = c.get("/api/expenses", params=period).json()
    assert (page["total"], len(page["expenses"])) == ("570.00", 3)
    actions = db.scalars(
        select(AuditLog.action)
        .where(AuditLog.entity_id == uuid.UUID(first["id"]))
        .order_by(AuditLog.id)
    ).all()
    assert actions == ["expense.added", "expense.voided"]
    assert db.scalar(select(Expense.amount).where(Expense.id == uuid.UUID(first["id"]))) == (
        Decimal("450.00")
    )


# --- Today's money and period totals ----------------------------------------------------------


def test_today_and_period_totals_tie_to_the_entries(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    direct = make(c, a, 0, 2, total_amount="5000")["id"]
    ota = make(c, a, 3, 5, total_amount="4000", source="airbnb")["id"]
    unpaid = make(c, a, 6, 7, total_amount="2500")["id"]
    make(c, a, 8, 9)  # no amount yet: not counted as due
    cancelled = make(c, a, 10, 11, total_amount="900")["id"]
    c.post(f"/api/bookings/{cancelled}/cancel", json={"reason": "Plans changed"})
    pay(c, direct, "2000")
    pay(c, ota, "3400", kind="channel", deducted="600")
    pay(c, direct, "300", kind="commission", party="Agent")
    gone = pay(c, unpaid, "1000")["payments"][0]["id"]
    c.post(f"/api/payments/{gone}/void", json={"reason": "Bounced"})
    spend(c, a, "450")
    spend(c, a, "200", property_id=str(a.p2.id), category="repairs")

    today = c.get("/api/money/today").json()
    # In: 2000 (guest) + 3400 (channel). Due: 3000 (direct) + 2500 (unpaid).
    assert (today["money_in"], today["spent"], today["due"], today["due_count"]) == (
        "5400.00",
        "650.00",
        "5500.00",
        2,
    )
    p1 = next(p for p in today["properties"] if p["property_id"] == str(a.p1.id))
    assert (p1["money_in"], p1["spent"]) == ("5400.00", "450.00")

    page = c.get("/api/payments", params={"start": TODAY, "end": TODAY}).json()
    # Gross 2000 + 3400 + 600; commission 600 + 300; net 6000 - 900.
    # The voided entry is listed but not counted.
    assert (page["gross"], page["commission"], page["net"]) == ("6000.00", "900.00", "5100.00")
    assert len(page["payments"]) == 4
    assert c.get("/api/payments", params={"start": TODAY, "end": "2000-01-01"}).status_code == 422
