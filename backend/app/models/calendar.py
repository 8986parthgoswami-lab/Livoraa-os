"""Bookings, date blocks, imported calendar events and iCal links.

Everything that can take a unit's dates is a row in one table, so one database rule covers all of
it: two rows that hold the same unit can never share a night.
"""

import secrets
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
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class EntryKind(StrEnum):
    BOOKING = "booking"
    BLOCK = "block"
    IMPORT = "import"


class EntryStatus(StrEnum):
    CONFIRMED = "confirmed"
    CHECKED_IN = "checked_in"
    CHECKED_OUT = "checked_out"
    CANCELLED = "cancelled"
    NO_SHOW = "no_show"


class Source(StrEnum):
    AIRBNB = "airbnb"
    MAKEMYTRIP = "makemytrip"
    BOOKING_COM = "booking_com"
    AGODA = "agoda"
    GOIBIBO = "goibibo"
    DIRECT = "direct"
    WHATSAPP = "whatsapp"
    PHONE = "phone"
    OTHER = "other"


class Alert(StrEnum):
    OVERLAP = "overlap"
    REMOVED_AT_SOURCE = "removed_at_source"
    DATES_CHANGED = "dates_changed"


LIVE = ("confirmed", "checked_in", "checked_out")
# Must match the exclusion rule in migration 0004.
HOLDS = "status IN ('confirmed','checked_in','checked_out') AND NOT overlapping"
NO_OVERLAP = "ex_calendar_entries_no_overlap"


def _list(values: type[StrEnum]) -> str:
    return ",".join(f"'{v.value}'" for v in values)


class CalendarEntry(Base):
    __tablename__ = "calendar_entries"
    __table_args__ = (
        # PRD FR-B2. [) means the last day is free again, so back-to-back stays are allowed.
        ExcludeConstraint(
            (text("unit_id"), "="),
            (text("daterange(start_date, end_date, '[)')"), "&&"),
            where=text(HOLDS),
            using="gist",
            name=NO_OVERLAP,
        ),
        ForeignKeyConstraint(
            ["business_id", "property_id", "unit_id"],
            ["units.business_id", "units.property_id", "units.id"],
            name="fk_calendar_entries_unit_same_business",
        ),
        ForeignKeyConstraint(
            ["business_id", "feed_id"],
            ["ical_feeds.business_id", "ical_feeds.id"],
            name="fk_calendar_entries_feed_same_business",
        ),
        UniqueConstraint("business_id", "number", name="uq_calendar_entries_number"),
        # Lets payments point at a booking of the same business and property.
        UniqueConstraint(
            "business_id", "property_id", "id", name="uq_calendar_entries_business_property_id"
        ),
        CheckConstraint("end_date > start_date", name="dates_valid"),
        CheckConstraint(f"kind IN ({_list(EntryKind)})", name="kind_valid"),
        CheckConstraint(f"status IN ({_list(EntryStatus)})", name="status_valid"),
        CheckConstraint(f"source IN ({_list(Source)})", name="source_valid"),
        CheckConstraint(f"alert IN ({_list(Alert)})", name="alert_valid"),
        CheckConstraint("guests_count BETWEEN 1 AND 100", name="guests_count_valid"),
        CheckConstraint("total_amount >= 0", name="total_amount_valid"),
        CheckConstraint(
            "kind = 'booking' OR status IN ('confirmed','cancelled')", name="simple_status"
        ),
        CheckConstraint(
            "(kind = 'booking') = (number IS NOT NULL)"
            " AND (kind <> 'booking' OR (guest_name IS NOT NULL AND source IS NOT NULL"
            " AND guests_count IS NOT NULL))",
            name="booking_fields",
        ),
        CheckConstraint("kind <> 'block' OR reason IS NOT NULL", name="block_has_reason"),
        CheckConstraint(
            "kind <> 'import' OR (feed_id IS NOT NULL AND external_uid IS NOT NULL)",
            name="import_has_feed",
        ),
        # Only an imported event may sit on top of something else, and only as a flagged conflict.
        CheckConstraint("NOT overlapping OR kind = 'import'", name="only_imports_overlap"),
        Index("ix_calendar_entries_property_dates", "business_id", "property_id", "start_date"),
        Index("ix_calendar_entries_unit", "unit_id"),
        Index(
            "uq_calendar_entries_feed_uid",
            "feed_id",
            "external_uid",
            unique=True,
            postgresql_where=text("status IN ('confirmed','checked_in','checked_out')"),
        ),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column()
    property_id: Mapped[uuid.UUID] = mapped_column()
    unit_id: Mapped[uuid.UUID] = mapped_column()
    kind: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(20), server_default="confirmed", default="confirmed")
    # Dates on the property's own calendar. The guest leaves on end_date.
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    # Shown as LV-1001; counts up within one business.
    number: Mapped[int | None] = mapped_column()
    guest_name: Mapped[str | None] = mapped_column(String(120))
    guest_phone: Mapped[str | None] = mapped_column(String(16))
    guests_count: Mapped[int | None] = mapped_column()
    source: Mapped[str | None] = mapped_column(String(20))
    # Rupees. Null means "not known yet".
    total_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    notes: Mapped[str | None] = mapped_column(Text)
    # Why dates are blocked, or why a booking was cancelled.
    reason: Mapped[str | None] = mapped_column(String(200))
    feed_id: Mapped[uuid.UUID | None] = mapped_column()
    external_uid: Mapped[str | None] = mapped_column(String(255))
    # The dates the outside calendar last gave, to notice when they change.
    external_start: Mapped[date | None] = mapped_column(Date)
    external_end: Mapped[date | None] = mapped_column(Date)
    overlapping: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    alert: Mapped[str | None] = mapped_column(String(20))
    alert_dismissed: Mapped[bool] = mapped_column(server_default=text("false"), default=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class BookingCounter(Base):
    """The last booking number used by each business."""

    __tablename__ = "booking_counters"
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"), primary_key=True)
    last_number: Mapped[int] = mapped_column()


class IcalFeed(Base):
    """An outside calendar (Airbnb, Booking.com...) read into one unit."""

    __tablename__ = "ical_feeds"
    __table_args__ = (
        UniqueConstraint("business_id", "id", name="uq_ical_feeds_business_id_id"),
        ForeignKeyConstraint(
            ["business_id", "property_id", "unit_id"],
            ["units.business_id", "units.property_id", "units.id"],
            name="fk_ical_feeds_unit_same_business",
        ),
        CheckConstraint(f"source IN ({_list(Source)})", name="source_valid"),
        CheckConstraint("url ~ '^https://'", name="url_https"),
        Index("ix_ical_feeds_unit", "unit_id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    business_id: Mapped[uuid.UUID] = mapped_column()
    property_id: Mapped[uuid.UUID] = mapped_column()
    unit_id: Mapped[uuid.UUID] = mapped_column()
    source: Mapped[str] = mapped_column(String(20))
    # Holds a secret key from the other platform: never logged, never sent back to the browser.
    url: Mapped[str] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class IcalExport(Base):
    """The secret link other platforms read for one unit."""

    __tablename__ = "ical_exports"
    __table_args__ = (
        UniqueConstraint("token", name="uq_ical_exports_token"),
        ForeignKeyConstraint(
            ["business_id", "property_id", "unit_id"],
            ["units.business_id", "units.property_id", "units.id"],
            name="fk_ical_exports_unit_same_business",
        ),
        CheckConstraint("length(token) >= 32", name="token_length"),
    )
    unit_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    business_id: Mapped[uuid.UUID] = mapped_column()
    property_id: Mapped[uuid.UUID] = mapped_column()
    token: Mapped[str] = mapped_column(String(64), default=lambda: secrets.token_urlsafe(24))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
