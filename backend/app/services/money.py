"""Booking money figures. One definition, used by every screen, so totals always agree.

For one booking, counting only entries that are not voided:
    guest      money the guest paid the business directly
    channel    money a channel or agent paid the business (after keeping its commission)
    deducted   commission the channel kept back from that money
    paid_out   commission the business paid separately

    gross received = guest + channel + deducted     everything the guest has paid, wherever
    balance        = booking amount - gross received   still owed by the guest (or their channel)
    commission     = deducted + paid_out
    net settlement = gross received - commission       what the business keeps

Each rupee is counted once: an advance and later payments are separate rows, never a total that
is updated, and a channel payout counts its kept commission once, on the same row.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import ColumnElement, Select, case, func, select
from sqlalchemy.orm import InstrumentedAttribute, Session

from app.api.deps import Context
from app.models import CalendarEntry, EntryKind, Payment, PaymentKind
from app.models.calendar import LIVE
from app.services.bookings import visible_entries

ZERO = Decimal("0.00")
CENT = Decimal("0.01")


def cents(value: Decimal | int) -> Decimal:
    """Always two decimal places. A database sum over no rows is a bare 0."""
    return Decimal(value).quantize(CENT)


@dataclass(frozen=True)
class Figures:
    total: Decimal | None
    guest: Decimal = ZERO
    channel: Decimal = ZERO
    deducted: Decimal = ZERO
    paid_out: Decimal = ZERO

    def __post_init__(self) -> None:
        for name in ("guest", "channel", "deducted", "paid_out"):
            object.__setattr__(self, name, cents(getattr(self, name)))
        if self.total is not None:
            object.__setattr__(self, "total", cents(self.total))

    @property
    def gross(self) -> Decimal:
        return self.guest + self.channel + self.deducted

    @property
    def balance(self) -> Decimal | None:
        return None if self.total is None else self.total - self.gross

    @property
    def commission(self) -> Decimal:
        return self.deducted + self.paid_out

    @property
    def net(self) -> Decimal:
        return self.gross - self.commission


def _sum_of(kind: PaymentKind, column: InstrumentedAttribute[Decimal]) -> ColumnElement[Decimal]:
    return func.coalesce(func.sum(case((Payment.kind == kind.value, column), else_=0)), 0)


def sums_by_booking() -> Select[uuid.UUID, Decimal, Decimal, Decimal, Decimal]:
    """Per booking: guest, channel, deducted, paid_out. Voided entries never count."""
    return (
        select(
            Payment.booking_id,
            _sum_of(PaymentKind.GUEST, Payment.amount).label("guest"),
            _sum_of(PaymentKind.CHANNEL, Payment.amount).label("channel"),
            _sum_of(PaymentKind.CHANNEL, Payment.deducted).label("deducted"),
            _sum_of(PaymentKind.COMMISSION, Payment.amount).label("paid_out"),
        )
        .where(Payment.voided_at.is_(None))
        .group_by(Payment.booking_id)
    )


def figures_for(db: Session, entries: Iterable[CalendarEntry]) -> dict[uuid.UUID, Figures]:
    """One query for any number of bookings."""
    entries = list(entries)
    if not entries:
        return {}
    ids = [e.id for e in entries]
    business_ids = {e.business_id for e in entries}
    rows = {
        row.booking_id: row
        for row in db.execute(
            sums_by_booking().where(
                Payment.booking_id.in_(ids), Payment.business_id.in_(business_ids)
            )
        )
    }
    out = {}
    for e in entries:
        row = rows.get(e.id)
        out[e.id] = (
            Figures(e.total_amount)
            if row is None
            else Figures(e.total_amount, row.guest, row.channel, row.deducted, row.paid_out)
        )
    return out


def gross_by_booking() -> Select[uuid.UUID, Decimal]:
    """Gross received per booking (guest + channel + deducted; never separate commission)."""
    sums = sums_by_booking().subquery()
    gross = sums.c.guest + sums.c.channel + sums.c.deducted
    return select(sums.c.booking_id, gross.label("gross"))


def due_bookings(ctx: Context) -> Select[CalendarEntry, Decimal]:
    """Live bookings with a known amount that is not fully paid, with their balance."""
    gross = gross_by_booking().subquery()
    balance = (CalendarEntry.total_amount - func.coalesce(gross.c.gross, 0)).label("balance")
    return (
        visible_entries(ctx)
        .outerjoin(gross, gross.c.booking_id == CalendarEntry.id)
        .add_columns(balance)
        .where(
            CalendarEntry.kind == EntryKind.BOOKING.value,
            CalendarEntry.status.in_(LIVE),
            CalendarEntry.total_amount.is_not(None),
            CalendarEntry.total_amount - func.coalesce(gross.c.gross, 0) > 0,
        )
    )
