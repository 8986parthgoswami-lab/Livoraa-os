"""Rules shared by bookings, date blocks and imported events.

Every change that could take or free dates first locks the unit row, so changes to one unit happen
one at a time. The exclusion constraint in the database is the final guard either way.
"""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from psycopg.errors import ExclusionViolation
from sqlalchemy import Select, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import Context
from app.core.permissions import Capability, capabilities_for
from app.models import (
    Alert,
    BookingCounter,
    CalendarEntry,
    EntryKind,
    Property,
    Source,
    Unit,
)
from app.models.calendar import LIVE
from app.services.scope import get_unit, visible_properties

FIRST_NUMBER = 1001
SOURCE_LABEL = {
    Source.AIRBNB: "Airbnb",
    Source.MAKEMYTRIP: "MakeMyTrip",
    Source.BOOKING_COM: "Booking.com",
    Source.AGODA: "Agoda",
    Source.GOIBIBO: "Goibibo",
    Source.DIRECT: "Direct",
    Source.WHATSAPP: "WhatsApp",
    Source.PHONE: "Phone",
    Source.OTHER: "Other",
}


def local_today(prop: Property) -> date:
    return datetime.now(ZoneInfo(prop.timezone)).date()


def reference(entry: CalendarEntry) -> str | None:
    return f"LV-{entry.number}" if entry.number is not None else None


def visible_entries(ctx: Context) -> Select[CalendarEntry]:
    """Entries of properties this person may see. Hidden (inactive) units stay hidden."""
    stmt = (
        select(CalendarEntry)
        .join(Unit, Unit.id == CalendarEntry.unit_id)
        .where(
            CalendarEntry.business_id == ctx.business_id,
            CalendarEntry.property_id.in_(visible_properties(ctx).with_only_columns(Property.id)),
        )
    )
    if Capability.UNIT_VIEW_INACTIVE not in capabilities_for(ctx.role):
        stmt = stmt.where(Unit.is_active)
    return stmt


def get_entry(
    db: Session,
    ctx: Context,
    entry_id: uuid.UUID,
    *kinds: EntryKind,
    lock: bool = False,
    also_lock: uuid.UUID | None = None,
) -> CalendarEntry:
    """404 when out of scope. With lock, the unit(s) are locked first, then the entry."""
    stmt = visible_entries(ctx).where(CalendarEntry.id == entry_id, CalendarEntry.kind.in_(kinds))
    entry = db.scalar(stmt)
    if entry is None:
        raise HTTPException(404, "Not found")
    if lock:
        units = sorted({entry.unit_id, also_lock or entry.unit_id})
        db.scalars(
            select(Unit)
            .where(Unit.id.in_(units), Unit.business_id == ctx.business_id)
            .order_by(Unit.id)
            .with_for_update()
        ).all()
        entry = db.scalar(
            stmt.with_for_update(of=CalendarEntry).execution_options(populate_existing=True)
        )
        if entry is None:
            raise HTTPException(404, "Not found")
        if entry.unit_id not in units:
            raise HTTPException(409, "Someone else just moved this. Please try again.")
    return entry


def bookable_unit(
    db: Session, ctx: Context, property_id: uuid.UUID, unit_id: uuid.UUID
) -> tuple[Property, Unit]:
    # A shared lock, so the property cannot be deactivated in the same moment.
    prop = db.scalar(
        visible_properties(ctx)
        .where(Property.id == property_id)
        .with_for_update(of=Property, read=True)
    )
    if prop is None:
        raise HTTPException(404, "Not found")
    unit = get_unit(db, ctx, property_id, unit_id, lock=True)
    if not prop.is_active or not unit.is_active:
        raise HTTPException(422, "This unit is not active, so it cannot take new dates.")
    return prop, unit


def describe(entry: CalendarEntry) -> str:
    if entry.kind == EntryKind.BOOKING:
        what = f"booking {reference(entry)} ({entry.guest_name})"
    elif entry.kind == EntryKind.BLOCK:
        what = f"blocked dates ({entry.reason})"
    else:
        what = f"a {SOURCE_LABEL[Source(entry.source or 'other')]} calendar event"
    return f"{what}, {entry.start_date:%d %b %Y} to {entry.end_date:%d %b %Y}"


def overlapping_entry(
    db: Session, unit_id: uuid.UUID, start: date, end: date, *, ignore: uuid.UUID | None = None
) -> CalendarEntry | None:
    """The first entry that holds any of these nights."""
    stmt = (
        select(CalendarEntry)
        .where(
            CalendarEntry.unit_id == unit_id,
            CalendarEntry.status.in_(LIVE),
            CalendarEntry.overlapping.is_(False),
            CalendarEntry.start_date < end,
            CalendarEntry.end_date > start,
        )
        .order_by(CalendarEntry.start_date)
        .limit(1)
    )
    if ignore is not None:
        stmt = stmt.where(CalendarEntry.id != ignore)
    return db.scalar(stmt)


@contextmanager
def no_overlap(
    db: Session, unit_id: uuid.UUID, start: date, end: date, *, ignore: uuid.UUID | None = None
) -> Iterator[None]:
    """Saves what happens inside. A clash becomes a 409 that names what is in the way."""
    clash = overlapping_entry(db, unit_id, start, end, ignore=ignore)
    if clash is not None:
        raise HTTPException(409, f"These dates overlap {describe(clash)}.")
    try:
        yield
        db.flush()
    except IntegrityError as exc:
        # Only if something saved without the unit lock. The database still refuses it.
        if not isinstance(exc.orig, ExclusionViolation):
            raise
        db.rollback()
        raise HTTPException(409, "These dates were just taken. Please check again.") from exc


def next_number(db: Session, business_id: uuid.UUID) -> int:
    stmt = insert(BookingCounter).values(business_id=business_id, last_number=FIRST_NUMBER)
    stmt = stmt.on_conflict_do_update(
        index_elements=[BookingCounter.business_id],
        set_={"last_number": BookingCounter.last_number + 1},
    )
    return int(db.execute(stmt.returning(BookingCounter.last_number)).scalar_one())


def recheck_conflicts(db: Session, unit_id: uuid.UUID) -> list[CalendarEntry]:
    """Imported events that clash are flagged, and take their dates once the clash is gone.

    Returns the newly flagged ones. The caller must hold the unit lock.
    """
    db.flush()
    flagged: list[CalendarEntry] = []
    for entry in db.scalars(
        select(CalendarEntry)
        .where(
            CalendarEntry.unit_id == unit_id,
            CalendarEntry.status.in_(LIVE),
            CalendarEntry.overlapping.is_(True),
        )
        .order_by(CalendarEntry.created_at, CalendarEntry.id)
    ).all():
        clash = overlapping_entry(db, unit_id, entry.start_date, entry.end_date, ignore=entry.id)
        if clash is None:
            entry.overlapping = False
            entry.alert = None
            entry.alert_dismissed = False
            db.flush()
        elif entry.alert != Alert.OVERLAP:
            entry.alert = Alert.OVERLAP.value
            entry.alert_dismissed = False
            flagged.append(entry)
    db.flush()
    return flagged


def upcoming_count(db: Session, prop: Property, unit_id: uuid.UUID | None = None) -> int:
    """Bookings that have not ended yet. A unit with these cannot be deactivated."""
    stmt = select(func.count()).where(
        CalendarEntry.property_id == prop.id,
        CalendarEntry.business_id == prop.business_id,
        CalendarEntry.kind == EntryKind.BOOKING.value,
        CalendarEntry.status.in_(("confirmed", "checked_in")),
        CalendarEntry.end_date > local_today(prop),
    )
    if unit_id is not None:
        stmt = stmt.where(CalendarEntry.unit_id == unit_id)
    return db.scalar(stmt) or 0


def place(entry: CalendarEntry) -> dict[str, Any]:
    """Where an entry is, for the activity log."""
    out = {"property_id": str(entry.property_id), "unit_id": str(entry.unit_id)}
    ref = reference(entry)
    return out | {"reference": ref} if ref else out
