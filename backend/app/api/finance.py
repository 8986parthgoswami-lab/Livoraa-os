"""Payments on bookings, property expenses and today's money (Milestone 4B).

Rules (docs/DECISIONS.md, Milestone 4B):
- Entries are only added or voided, never edited or deleted. Every add and void is logged.
- The same request sent twice (double tap, retry) adds one entry: `client_key` is unique.
- An entry just like an earlier one (same booking or property, kind, amount and day) needs an
  explicit "record it anyway", so two people cannot record the same UPI payment by accident.
- Guest payments and channel payouts cannot take a booking past its amount.
- Who may do what: app.core.permissions; where: property scoping, as for bookings.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import Select, and_, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from app.api.deps import Context, Db, require
from app.api.properties import log_change
from app.api.schemas import (
    BookingMoneyOut,
    ExpenseIn,
    ExpenseOut,
    ExpensesPage,
    MoneyTodayOut,
    PaymentIn,
    PaymentOut,
    PaymentsPage,
    PropertyMoneyOut,
    VoidIn,
)
from app.core.permissions import Capability, capabilities_for
from app.models import (
    CalendarEntry,
    EntryKind,
    Expense,
    Payment,
    PaymentKind,
    Property,
    Source,
    User,
)
from app.services import audit
from app.services.bookings import SOURCE_LABEL, local_today, place, reference, visible_entries
from app.services.money import ZERO, Figures, cents, due_bookings, figures_for
from app.services.scope import get_property, visible_properties

router = APIRouter(prefix="/api", tags=["money"])

Viewer = Annotated[Context, Depends(require(Capability.BOOKING_VIEW))]
Recorder = Annotated[Context, Depends(require(Capability.PAYMENT_RECORD))]
Manager = Annotated[Context, Depends(require(Capability.PAYMENT_MANAGE))]
Spender = Annotated[Context, Depends(require(Capability.EXPENSE_MANAGE))]
MoneyViewer = Annotated[Context, Depends(require(Capability.MONEY_VIEW))]

PAGE = 500
MAX_PERIOD_DAYS = 366
CHANNELS = {
    Source.AIRBNB,
    Source.MAKEMYTRIP,
    Source.BOOKING_COM,
    Source.AGODA,
    Source.GOIBIBO,
}

Recorded = aliased(User)
Voider = aliased(User)


def _sees_money(ctx: Context) -> bool:
    return Capability.MONEY_VIEW in capabilities_for(ctx.role)


def _rupees(value: Decimal) -> str:
    return f"₹{value:,.2f}"


def _check_day(day: date, today: date) -> None:
    if day > today:
        raise HTTPException(422, "The date cannot be in the future.")
    if day < today - timedelta(days=MAX_PERIOD_DAYS):
        raise HTTPException(422, "The date must be within the last year.")


def _duplicate(message: str) -> HTTPException:
    return HTTPException(409, {"code": "possible_duplicate", "message": message})


def _booking(db: Session, ctx: Context, booking_id: uuid.UUID, *, lock: bool) -> CalendarEntry:
    stmt = visible_entries(ctx).where(
        CalendarEntry.id == booking_id, CalendarEntry.kind == EntryKind.BOOKING.value
    )
    if lock:
        # One money change per booking at a time, so two people cannot both take the last
        # rupee of a balance.
        stmt = stmt.with_for_update(of=CalendarEntry)
    entry = db.scalar(stmt)
    if entry is None:
        raise HTTPException(404, "Not found")
    return entry


# --- Reading ----------------------------------------------------------------------------------


def _payment_rows(ctx: Context) -> Select[Payment, CalendarEntry, str, str]:
    return (
        select(Payment, CalendarEntry, Recorded.full_name, Voider.full_name)
        .join(
            CalendarEntry,
            (CalendarEntry.id == Payment.booking_id)
            & (CalendarEntry.business_id == Payment.business_id),
        )
        .outerjoin(Recorded, Recorded.id == Payment.recorded_by)
        .outerjoin(Voider, Voider.id == Payment.voided_by)
        .where(
            Payment.business_id == ctx.business_id,
            Payment.booking_id.in_(visible_entries(ctx).with_only_columns(CalendarEntry.id)),
        )
    )


def _payment_out(
    p: Payment, entry: CalendarEntry, by: str | None, void_by: str | None, *, full: bool
) -> PaymentOut:
    amount: Decimal = p.amount
    deducted: Decimal | None = p.deducted
    if not full:
        # People who may not see commissions see what the guest paid through the channel.
        amount, deducted = p.amount + p.deducted, None
    return PaymentOut(
        id=p.id,
        booking_id=p.booking_id,
        booking_reference=reference(entry),
        guest_name=entry.guest_name,
        property_id=p.property_id,
        kind=PaymentKind(p.kind),
        amount=amount,
        deducted=deducted,
        mode=p.mode,
        party=p.party,
        paid_on=p.paid_on,
        reference=p.reference,
        note=p.note,
        recorded_by_name=by,
        created_at=p.created_at,
        voided_at=p.voided_at,
        voided_by_name=void_by,
        void_reason=p.void_reason,
    )


def _booking_money(db: Session, ctx: Context, entry: CalendarEntry) -> BookingMoneyOut:
    full = _sees_money(ctx)
    figures = figures_for(db, [entry])[entry.id]
    stmt = _payment_rows(ctx).where(Payment.booking_id == entry.id)
    if not full:
        stmt = stmt.where(Payment.kind != PaymentKind.COMMISSION.value)
    rows = db.execute(stmt.order_by(Payment.paid_on.desc(), Payment.created_at.desc())).all()
    return BookingMoneyOut(
        total=figures.total,
        received=figures.gross,
        balance=figures.balance,
        commission=figures.commission if full else None,
        net=figures.net if full else None,
        payments=[_payment_out(*row, full=full) for row in rows],
    )


@router.get("/bookings/{entry_id}/money")
def booking_money(entry_id: uuid.UUID, ctx: Viewer, db: Db) -> BookingMoneyOut:
    return _booking_money(db, ctx, _booking(db, ctx, entry_id, lock=False))


def _period(start: date, end: date) -> None:
    if end < start:
        raise HTTPException(422, "The end date must be on or after the start date.")
    if (end - start).days >= MAX_PERIOD_DAYS:
        raise HTTPException(422, "Choose at most one year.")


def _in_scope(ctx: Context, db: Session, property_id: uuid.UUID | None) -> Any:
    if property_id is not None:
        return Property.id == get_property(db, ctx, property_id).id
    return Property.id.in_(visible_properties(ctx).with_only_columns(Property.id))


@router.get("/payments")
def list_payments(
    ctx: MoneyViewer,
    db: Db,
    start: date,
    end: date,
    property_id: uuid.UUID | None = None,
) -> PaymentsPage:
    """Entries by the day the money moved, newest first. Totals cover every entry, not one page."""
    _period(start, end)
    props = select(Property.id).where(
        Property.business_id == ctx.business_id, _in_scope(ctx, db, property_id)
    )
    where = and_(Payment.paid_on >= start, Payment.paid_on <= end, Payment.property_id.in_(props))
    rows = db.execute(
        _payment_rows(ctx)
        .where(where)
        .order_by(Payment.paid_on.desc(), Payment.created_at.desc())
        .limit(PAGE + 1)
    ).all()
    total = db.execute(
        select(
            func.coalesce(func.sum(Payment.amount).filter(Payment.kind == "guest"), 0),
            func.coalesce(func.sum(Payment.amount).filter(Payment.kind == "channel"), 0),
            func.coalesce(func.sum(Payment.deducted), 0),
            func.coalesce(func.sum(Payment.amount).filter(Payment.kind == "commission"), 0),
        ).where(Payment.business_id == ctx.business_id, Payment.voided_at.is_(None), where)
    ).one()
    figures = Figures(None, *total)
    return PaymentsPage(
        payments=[_payment_out(*row, full=True) for row in rows[:PAGE]],
        gross=figures.gross,
        commission=figures.commission,
        net=figures.net,
        more=len(rows) > PAGE,
    )


# --- Recording payments -----------------------------------------------------------------------


def _payment_log(entry: CalendarEntry, p: Payment) -> dict[str, Any]:
    return place(entry) | {
        "booking_id": str(entry.id),
        "booking": reference(entry),
        "kind": p.kind,
        "amount": str(p.amount),
        "deducted": str(p.deducted),
        "mode": p.mode,
        "party": p.party,
        "paid_on": p.paid_on.isoformat(),
        "payment_reference": p.reference,
        "note": audit.hide_private(p.note),
    }


def _same_payment(p: Payment, entry: CalendarEntry, body: PaymentIn) -> bool:
    return (p.booking_id, p.kind, p.amount, p.deducted) == (
        entry.id,
        body.kind.value,
        body.amount,
        body.deducted,
    )


@router.post("/bookings/{entry_id}/payments", status_code=201)
def record_payment(entry_id: uuid.UUID, body: PaymentIn, ctx: Recorder, db: Db) -> BookingMoneyOut:
    if body.kind != PaymentKind.GUEST and Capability.PAYMENT_MANAGE not in capabilities_for(
        ctx.role
    ):
        raise HTTPException(
            403, "Only a manager or owner can record channel payouts and commission."
        )
    if body.kind != PaymentKind.CHANNEL and body.deducted:
        raise HTTPException(422, "Only a channel payout can have commission kept back.")
    entry = _booking(db, ctx, entry_id, lock=True)

    earlier = db.scalar(
        select(Payment).where(
            Payment.business_id == ctx.business_id, Payment.client_key == body.client_key
        )
    )
    if earlier is not None:
        # The same form sent twice: answer as if this were the first time.
        if not _same_payment(earlier, entry, body):
            raise HTTPException(409, "This form was already saved. Close it and start again.")
        return _booking_money(db, ctx, entry)

    prop = db.get_one(Property, entry.property_id)
    paid_on = body.paid_on or local_today(prop)
    _check_day(paid_on, local_today(prop))

    figures = figures_for(db, [entry])[entry.id]
    if body.kind == PaymentKind.COMMISSION:
        if figures.total is not None and figures.commission + body.amount > figures.total:
            raise HTTPException(422, "Commission cannot be more than the booking amount.")
    elif figures.balance is not None:
        if figures.balance <= 0:
            raise HTTPException(422, "Nothing is due on this booking.")
        if body.amount + body.deducted > figures.balance:
            raise HTTPException(422, f"That is more than the {_rupees(figures.balance)} still due.")

    party = body.party
    if party is None and body.kind != PaymentKind.GUEST:
        source = Source(entry.source or "other")
        if source not in CHANNELS:
            raise HTTPException(422, "Say who paid or was paid.")
        party = SOURCE_LABEL[source]

    if not body.allow_duplicate:
        twin = db.scalar(
            select(Payment.id).where(
                Payment.business_id == ctx.business_id,
                Payment.booking_id == entry.id,
                Payment.kind == body.kind.value,
                Payment.amount == body.amount,
                Payment.paid_on == paid_on,
                Payment.voided_at.is_(None),
            )
        )
        if twin is not None:
            raise _duplicate(
                f"{_rupees(body.amount)} was already recorded for {reference(entry)} on this day."
            )

    payment = Payment(
        id=uuid.uuid4(),
        business_id=ctx.business_id,
        property_id=entry.property_id,
        booking_id=entry.id,
        kind=body.kind.value,
        amount=body.amount,
        deducted=body.deducted,
        mode=body.mode.value,
        party=party,
        paid_on=paid_on,
        reference=body.reference,
        note=body.note,
        client_key=body.client_key,
        recorded_by=ctx.user.id,
    )
    db.add(payment)
    log_change(db, ctx, "payment.recorded", "payment", payment.id, _payment_log(entry, payment))
    try:
        db.commit()
    except IntegrityError as error:
        # Lost a race with the same form: the booking lock makes this very unlikely.
        db.rollback()
        raise HTTPException(
            409, "This form was already saved. Close it and start again."
        ) from error
    return _booking_money(db, ctx, entry)


@router.post("/payments/{payment_id}/void")
def void_payment(payment_id: uuid.UUID, body: VoidIn, ctx: Manager, db: Db) -> BookingMoneyOut:
    row = db.execute(
        _payment_rows(ctx).where(Payment.id == payment_id).with_for_update(of=Payment)
    ).first()
    if row is None:
        raise HTTPException(404, "Not found")
    payment, entry = row[0], row[1]
    if payment.voided_at is not None:
        raise HTTPException(409, "This entry was already voided.")
    payment.voided_at = datetime.now(UTC)
    payment.voided_by = ctx.user.id
    payment.void_reason = body.reason
    log_change(
        db,
        ctx,
        "payment.voided",
        "payment",
        payment.id,
        _payment_log(entry, payment) | {"reason": audit.hide_private(body.reason)},
    )
    db.commit()
    return _booking_money(db, ctx, entry)


# --- Expenses ---------------------------------------------------------------------------------


def _expense_rows(ctx: Context) -> Select[Expense, str, str]:
    return (
        select(Expense, Recorded.full_name, Voider.full_name)
        .outerjoin(Recorded, Recorded.id == Expense.created_by)
        .outerjoin(Voider, Voider.id == Expense.voided_by)
        .where(
            Expense.business_id == ctx.business_id,
            Expense.property_id.in_(visible_properties(ctx).with_only_columns(Property.id)),
        )
    )


def _expense_out(e: Expense, by: str | None, void_by: str | None) -> ExpenseOut:
    return ExpenseOut(
        id=e.id,
        property_id=e.property_id,
        category=e.category,
        amount=e.amount,
        mode=e.mode,
        spent_on=e.spent_on,
        note=e.note,
        created_by_name=by,
        created_at=e.created_at,
        voided_at=e.voided_at,
        voided_by_name=void_by,
        void_reason=e.void_reason,
    )


def _expense_log(e: Expense) -> dict[str, Any]:
    return {
        "property_id": str(e.property_id),
        "category": e.category,
        "amount": str(e.amount),
        "mode": e.mode,
        "spent_on": e.spent_on.isoformat(),
        "note": audit.hide_private(e.note),
    }


def _one_expense(db: Session, ctx: Context, expense_id: uuid.UUID) -> ExpenseOut:
    row = db.execute(_expense_rows(ctx).where(Expense.id == expense_id)).one()
    return _expense_out(*row)


@router.post("/expenses", status_code=201)
def add_expense(body: ExpenseIn, ctx: Spender, db: Db) -> ExpenseOut:
    prop = get_property(db, ctx, body.property_id)
    earlier = db.scalar(
        select(Expense).where(
            Expense.business_id == ctx.business_id, Expense.client_key == body.client_key
        )
    )
    if earlier is not None:
        same = (earlier.property_id, earlier.category, earlier.amount) == (
            prop.id,
            body.category.value,
            body.amount,
        )
        if not same:
            raise HTTPException(409, "This form was already saved. Close it and start again.")
        return _one_expense(db, ctx, earlier.id)
    spent_on = body.spent_on or local_today(prop)
    _check_day(spent_on, local_today(prop))
    if not body.allow_duplicate:
        twin = db.scalar(
            select(Expense.id).where(
                Expense.business_id == ctx.business_id,
                Expense.property_id == prop.id,
                Expense.category == body.category.value,
                Expense.amount == body.amount,
                Expense.spent_on == spent_on,
                Expense.voided_at.is_(None),
            )
        )
        if twin is not None:
            raise _duplicate(
                f"The same {_rupees(body.amount)} expense was already added for this day."
            )
    expense = Expense(
        id=uuid.uuid4(),
        business_id=ctx.business_id,
        property_id=prop.id,
        category=body.category.value,
        amount=body.amount,
        mode=body.mode.value,
        spent_on=spent_on,
        note=body.note,
        client_key=body.client_key,
        created_by=ctx.user.id,
    )
    db.add(expense)
    log_change(db, ctx, "expense.added", "expense", expense.id, _expense_log(expense))
    try:
        db.commit()
    except IntegrityError:
        # The same form arrived twice at the same moment; the first one was saved.
        db.rollback()
        first = db.scalar(
            select(Expense.id).where(
                Expense.business_id == ctx.business_id, Expense.client_key == body.client_key
            )
        )
        if first is None:
            raise
        return _one_expense(db, ctx, first)
    return _one_expense(db, ctx, expense.id)


@router.get("/expenses")
def list_expenses(
    ctx: MoneyViewer,
    db: Db,
    start: date,
    end: date,
    property_id: uuid.UUID | None = None,
) -> ExpensesPage:
    _period(start, end)
    props = select(Property.id).where(
        Property.business_id == ctx.business_id, _in_scope(ctx, db, property_id)
    )
    where = and_(Expense.spent_on >= start, Expense.spent_on <= end, Expense.property_id.in_(props))
    rows = db.execute(
        _expense_rows(ctx)
        .where(where)
        .order_by(Expense.spent_on.desc(), Expense.created_at.desc())
        .limit(PAGE + 1)
    ).all()
    total = db.scalar(
        select(func.coalesce(func.sum(Expense.amount), 0)).where(
            Expense.business_id == ctx.business_id, Expense.voided_at.is_(None), where
        )
    )
    return ExpensesPage(
        expenses=[_expense_out(*row) for row in rows[:PAGE]],
        total=cents(total or 0),
        more=len(rows) > PAGE,
    )


@router.post("/expenses/{expense_id}/void")
def void_expense(expense_id: uuid.UUID, body: VoidIn, ctx: Spender, db: Db) -> ExpenseOut:
    expense = db.scalar(
        _expense_rows(ctx)
        .with_only_columns(Expense)
        .where(Expense.id == expense_id)
        .with_for_update(of=Expense)
    )
    if expense is None:
        raise HTTPException(404, "Not found")
    if expense.voided_at is not None:
        raise HTTPException(409, "This entry was already voided.")
    expense.voided_at = datetime.now(UTC)
    expense.voided_by = ctx.user.id
    expense.void_reason = body.reason
    log_change(
        db,
        ctx,
        "expense.voided",
        "expense",
        expense.id,
        _expense_log(expense) | {"reason": audit.hide_private(body.reason)},
    )
    db.commit()
    return _one_expense(db, ctx, expense.id)


# --- Today's money (Overview) -----------------------------------------------------------------


@router.get("/money/today")
def money_today(ctx: MoneyViewer, db: Db) -> MoneyTodayOut:
    """Each property's own "today". Inactive properties are left out, as on Overview."""
    out = []
    for prop in db.scalars(visible_properties(ctx).where(Property.is_active)).all():
        today = local_today(prop)
        money_in = db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.business_id == ctx.business_id,
                Payment.property_id == prop.id,
                Payment.kind.in_((PaymentKind.GUEST.value, PaymentKind.CHANNEL.value)),
                Payment.paid_on == today,
                Payment.voided_at.is_(None),
            )
        )
        spent = db.scalar(
            select(func.coalesce(func.sum(Expense.amount), 0)).where(
                Expense.business_id == ctx.business_id,
                Expense.property_id == prop.id,
                Expense.spent_on == today,
                Expense.voided_at.is_(None),
            )
        )
        due = due_bookings(ctx).where(CalendarEntry.property_id == prop.id).subquery()
        due_sum, due_count = db.execute(
            select(func.coalesce(func.sum(due.c.balance), 0), func.count())
        ).one()
        out.append(
            PropertyMoneyOut(
                property_id=prop.id,
                day=today,
                money_in=cents(money_in or 0),
                spent=cents(spent or 0),
                due=cents(due_sum),
                due_count=due_count,
            )
        )
    return MoneyTodayOut(
        properties=out,
        money_in=sum((p.money_in for p in out), ZERO),
        spent=sum((p.spent for p in out), ZERO),
        due=sum((p.due for p in out), ZERO),
        due_count=sum(p.due_count for p in out),
    )
