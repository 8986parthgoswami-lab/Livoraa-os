"""Money on bookings (payments, channel settlements, commissions) and property expenses.

Entries are never edited or deleted. A mistake is voided (who, when, why) and stays visible, so the
totals always tie to the list of entries that are not voided. See docs/DECISIONS.md, Milestone 4B.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PaymentKind(StrEnum):
    # Money the guest paid the business directly (advance, balance, cash at check-in).
    GUEST = "guest"
    # Money a channel (Airbnb, MakeMyTrip...) or agent paid the business for this booking, after
    # keeping its commission. The kept commission is recorded on the same row as `deducted`.
    CHANNEL = "channel"
    # Commission the business paid to a channel or agent separately (not kept back by them).
    COMMISSION = "commission"


class PayMode(StrEnum):
    UPI = "upi"
    CASH = "cash"
    CARD = "card"
    BANK = "bank"


class ExpenseCategory(StrEnum):
    # Operating costs only. Commissions are recorded on bookings, never here (no double counting);
    # owner withdrawals and transfers between accounts are not expenses.
    CLEANING = "cleaning"
    LAUNDRY = "laundry"
    UTILITIES = "utilities"
    REPAIRS = "repairs"
    SUPPLIES = "supplies"
    STAFF = "staff"
    OTHER = "other"


def _list(values: type[StrEnum]) -> str:
    return ",".join(f"'{v.value}'" for v in values)


_VOID_COMPLETE = (
    "(voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)"
    " OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL)"
)
MAX_AMOUNT = Decimal("10000000")


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (
        # Same business and property as its booking. If a manager moves the booking to another
        # property, its money moves with it.
        ForeignKeyConstraint(
            ["business_id", "property_id", "booking_id"],
            [
                "calendar_entries.business_id",
                "calendar_entries.property_id",
                "calendar_entries.id",
            ],
            name="fk_payments_booking_same_business",
            onupdate="CASCADE",
        ),
        ForeignKeyConstraint(
            ["business_id", "recorded_by"],
            ["users.business_id", "users.id"],
            name="fk_payments_recorder_same_business",
        ),
        ForeignKeyConstraint(
            ["business_id", "voided_by"],
            ["users.business_id", "users.id"],
            name="fk_payments_voider_same_business",
        ),
        # A retried request (double tap, network retry) finds the first one instead of adding twice.
        UniqueConstraint("business_id", "client_key", name="uq_payments_client_key"),
        CheckConstraint(f"kind IN ({_list(PaymentKind)})", name="kind_valid"),
        CheckConstraint(f"mode IN ({_list(PayMode)})", name="mode_valid"),
        CheckConstraint(f"amount > 0 AND amount <= {MAX_AMOUNT}", name="amount_valid"),
        CheckConstraint(
            f"deducted >= 0 AND deducted <= {MAX_AMOUNT} AND (kind = 'channel' OR deducted = 0)",
            name="deducted_valid",
        ),
        CheckConstraint(_VOID_COMPLETE, name="void_complete"),
        Index("ix_payments_booking", "booking_id"),
        Index("ix_payments_property_day", "business_id", "property_id", "paid_on"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    property_id: Mapped[uuid.UUID] = mapped_column()
    booking_id: Mapped[uuid.UUID] = mapped_column()
    kind: Mapped[str] = mapped_column(String(12))
    # Rupees that actually moved: received for guest and channel, paid out for commission.
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    # Channel rows only: commission the channel kept back before paying.
    deducted: Mapped[Decimal] = mapped_column(
        Numeric(12, 2), server_default=text("0"), default=Decimal(0)
    )
    mode: Mapped[str] = mapped_column(String(10))
    # Who paid or was paid, other than the guest: "Airbnb", "Sharma Travels".
    party: Mapped[str | None] = mapped_column(String(80))
    # The property's own calendar date the money moved.
    paid_on: Mapped[date] = mapped_column(Date)
    # UPI or bank transaction ID, receipt number.
    reference: Mapped[str | None] = mapped_column(String(80))
    note: Mapped[str | None] = mapped_column(String(200))
    client_key: Mapped[uuid.UUID] = mapped_column()
    recorded_by: Mapped[uuid.UUID] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    voided_by: Mapped[uuid.UUID | None] = mapped_column()
    void_reason: Mapped[str | None] = mapped_column(String(200))


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (
        ForeignKeyConstraint(
            ["business_id", "property_id"],
            ["properties.business_id", "properties.id"],
            name="fk_expenses_property_same_business",
        ),
        ForeignKeyConstraint(
            ["business_id", "created_by"],
            ["users.business_id", "users.id"],
            name="fk_expenses_creator_same_business",
        ),
        ForeignKeyConstraint(
            ["business_id", "voided_by"],
            ["users.business_id", "users.id"],
            name="fk_expenses_voider_same_business",
        ),
        UniqueConstraint("business_id", "client_key", name="uq_expenses_client_key"),
        CheckConstraint(f"category IN ({_list(ExpenseCategory)})", name="category_valid"),
        CheckConstraint(f"mode IN ({_list(PayMode)})", name="mode_valid"),
        CheckConstraint(f"amount > 0 AND amount <= {MAX_AMOUNT}", name="amount_valid"),
        CheckConstraint(_VOID_COMPLETE, name="void_complete"),
        Index("ix_expenses_property_day", "business_id", "property_id", "spent_on"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    property_id: Mapped[uuid.UUID] = mapped_column()
    category: Mapped[str] = mapped_column(String(20))
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    mode: Mapped[str] = mapped_column(String(10))
    spent_on: Mapped[date] = mapped_column(Date)
    note: Mapped[str | None] = mapped_column(String(200))
    client_key: Mapped[uuid.UUID] = mapped_column()
    created_by: Mapped[uuid.UUID] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    voided_by: Mapped[uuid.UUID | None] = mapped_column()
    void_reason: Mapped[str | None] = mapped_column(String(200))
