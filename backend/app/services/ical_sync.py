"""Brings outside calendars into LIVORAA. Runs in the background and on "Sync now"."""

import logging
import re
import threading
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select, text, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import get_engine
from app.models import Alert, CalendarEntry, EntryKind, IcalFeed, Property, Unit
from app.models.calendar import LIVE
from app.services import audit, ical
from app.services.bookings import local_today, place, recheck_conflicts

logger = logging.getLogger(__name__)
# Airbnb lists dates it blocked because of our own export under this name.
_AIRBNB_COPY = re.compile(r"^airbnb \(not available\)$", re.IGNORECASE)
_ADVISORY_LOCK = 748_301


def _log(db: Session, action: str, entry: CalendarEntry, details: dict[str, Any]) -> None:
    audit.record(
        db,
        business_id=entry.business_id,
        actor_user_id=None,
        action=action,
        entity_type=entry.kind,
        entity_id=entry.id,
        details=place(entry) | {"booking_source": entry.source} | details,
    )


def _dates(entry: CalendarEntry) -> list[str]:
    return [entry.start_date.isoformat(), entry.end_date.isoformat()]


def _is_copy_of_ours(db: Session, feed: IcalFeed, event: ical.Event) -> bool:
    """True when every night is already held by something we exported to that platform."""
    if not _AIRBNB_COPY.match(event.summary.strip()):
        return False
    night = event.start
    rows = db.execute(
        select(CalendarEntry.start_date, CalendarEntry.end_date)
        .where(
            CalendarEntry.unit_id == feed.unit_id,
            CalendarEntry.status.in_(LIVE),
            CalendarEntry.feed_id.is_(None),
            CalendarEntry.end_date > event.start,
        )
        .order_by(CalendarEntry.start_date)
    )
    for start, end in rows:
        if start > night:
            return False
        night = max(night, end)
        if night >= event.end:
            return True
    return False


def apply_events(db: Session, feed_id: uuid.UUID, events: list[ical.Event]) -> None:
    """Make this feed's entries match the calendar. The caller commits."""
    feed = db.get_one(IcalFeed, feed_id)
    db.scalar(select(Unit).where(Unit.id == feed.unit_id).with_for_update())
    prop = db.get_one(Property, feed.property_id)
    db.refresh(feed)
    if not feed.is_active:
        return
    today = local_today(prop)
    incoming = {e.uid: e for e in events if e.end > today and not _is_copy_of_ours(db, feed, e)}
    live = db.scalars(
        select(CalendarEntry)
        .where(CalendarEntry.feed_id == feed.id, CalendarEntry.status.in_(LIVE))
        .with_for_update()
    ).all()
    # Platforms drop finished stays from their calendars, so those are left alone.
    for entry in live:
        if entry.end_date > today:
            _update(db, entry, incoming.get(entry.external_uid or ""))
    known = {entry.external_uid for entry in live}
    for event in sorted(incoming.values(), key=lambda e: (e.start, e.uid)):
        if event.uid not in known:
            _add(db, feed, event)
    for entry in recheck_conflicts(db, feed.unit_id):
        _log(db, "import.conflict", entry, {"dates": _dates(entry)})


def _update(db: Session, entry: CalendarEntry, event: ical.Event | None) -> None:
    if event is None:
        if entry.kind == EntryKind.IMPORT:
            entry.status = "cancelled"
            entry.overlapping = False
            entry.alert = None
            _log(db, "import.removed", entry, {"dates": _dates(entry)})
        elif entry.alert != Alert.REMOVED_AT_SOURCE:
            # A booking holds guest details, so a person decides whether to cancel it.
            entry.alert, entry.alert_dismissed = Alert.REMOVED_AT_SOURCE.value, False
            _log(db, "booking.alert", entry, {"alert": entry.alert})
        db.flush()
        return
    if entry.alert == Alert.REMOVED_AT_SOURCE:
        entry.alert, entry.alert_dismissed = None, False
    if (entry.external_start, entry.external_end) != (event.start, event.end):
        entry.external_start, entry.external_end = event.start, event.end
        if entry.kind == EntryKind.IMPORT:
            before = _dates(entry)
            entry.overlapping = True
            entry.alert = None
            db.flush()
            entry.start_date, entry.end_date = event.start, event.end
            _log(db, "import.changed", entry, {"dates": [*before, *_dates(entry)]})
        elif (entry.start_date, entry.end_date) == (event.start, event.end):
            entry.alert = None
        else:
            entry.alert, entry.alert_dismissed = Alert.DATES_CHANGED.value, False
            _log(db, "booking.alert", entry, {"alert": entry.alert})
    db.flush()


def _add(db: Session, feed: IcalFeed, event: ical.Event) -> None:
    entry = CalendarEntry(
        id=uuid.uuid4(),
        business_id=feed.business_id,
        property_id=feed.property_id,
        unit_id=feed.unit_id,
        kind=EntryKind.IMPORT.value,
        start_date=event.start,
        end_date=event.end,
        external_start=event.start,
        external_end=event.end,
        source=feed.source,
        feed_id=feed.id,
        external_uid=event.uid,
        # Takes its dates in recheck_conflicts, if nothing else holds them.
        overlapping=True,
    )
    db.add(entry)
    db.flush()
    _log(db, "import.added", entry, {"dates": _dates(entry)})


def sync_feed(feed_id: uuid.UUID) -> None:
    """Fetch and apply one feed. A failure keeps the dates already imported."""
    engine = get_engine()
    with Session(engine) as db:
        row = db.execute(
            select(IcalFeed.url, Property.timezone)
            .join(Property, Property.id == IcalFeed.property_id)
            .where(IcalFeed.id == feed_id, IcalFeed.is_active)
        ).one_or_none()
        if row is None:
            return
        db.execute(
            update(IcalFeed).where(IcalFeed.id == feed_id).values(last_attempt_at=datetime.now(UTC))
        )
        db.commit()
    error: str | None = None
    try:
        events = ical.parse(ical.fetch(row.url), ZoneInfo(row.timezone))
        with Session(engine) as db:
            apply_events(db, feed_id, events)
            db.commit()
    except ical.IcalError as exc:
        error = str(exc)[:200]
    except Exception as exc:
        # The message could contain the link, so only the kind of error is logged.
        logger.error("iCal sync failed for feed %s: %s", feed_id, type(exc).__name__)
        error = "Something went wrong while reading this calendar."
    values: dict[str, Any] = {"last_error": error}
    if error is None:
        values["last_success_at"] = datetime.now(UTC)
    with Session(engine) as db:
        db.execute(update(IcalFeed).where(IcalFeed.id == feed_id).values(**values))
        db.commit()


def sync_due() -> None:
    """Sync every feed that has not been read for a while. Only one process does this at a time."""
    minutes = get_settings().ical_sync_minutes
    with get_engine().connect() as guard:
        if not guard.scalar(text("SELECT pg_try_advisory_lock(:k)"), {"k": _ADVISORY_LOCK}):
            return
        # The lock belongs to the connection, so it stays without an open transaction.
        guard.commit()
        try:
            limit = datetime.now(UTC) - timedelta(minutes=minutes)
            with Session(get_engine()) as db:
                due = db.scalars(
                    select(IcalFeed.id)
                    .join(Unit, Unit.id == IcalFeed.unit_id)
                    .join(Property, Property.id == IcalFeed.property_id)
                    .where(
                        IcalFeed.is_active,
                        Unit.is_active,
                        Property.is_active,
                        or_(IcalFeed.last_attempt_at.is_(None), IcalFeed.last_attempt_at < limit),
                    )
                ).all()
            for feed_id in due:
                sync_feed(feed_id)
        finally:
            guard.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": _ADVISORY_LOCK})
            guard.commit()


def run_forever(stop: threading.Event) -> None:
    while not stop.wait(60):
        try:
            sync_due()
        except Exception as exc:
            logger.error("iCal background sync failed: %s", type(exc).__name__)
