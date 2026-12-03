"""Links between a unit's calendar and outside calendars (PRD FR-B6)."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.api.deps import Context, Db, require
from app.api.properties import log_change
from app.api.schemas import FeedIn, FeedOut, IcalOut
from app.core.config import get_settings
from app.core.permissions import Capability
from app.core.security import new_qr_token
from app.models import Business, CalendarEntry, EntryKind, IcalExport, IcalFeed, Property, Unit
from app.models.calendar import LIVE
from app.services import ical
from app.services.bookings import local_today, recheck_conflicts
from app.services.ical_sync import sync_feed
from app.services.scope import get_unit, visible_properties

router = APIRouter(prefix="/api", tags=["ical"])
public = APIRouter(prefix="/api", tags=["ical"])

Admin = Annotated[Context, Depends(require(Capability.ICAL_MANAGE))]
MAX_FEEDS = 10
# "Sync now" may not be used to flood another website.
MANUAL_GAP = timedelta(seconds=30)


def _feed_out(feed: IcalFeed) -> FeedOut:
    return FeedOut(
        id=feed.id,
        source=feed.source,
        host=urlsplit(feed.url).hostname or "",
        last_attempt_at=feed.last_attempt_at,
        last_success_at=feed.last_success_at,
        last_error=feed.last_error,
    )


def _active_feeds(db: Session, unit: Unit) -> list[IcalFeed]:
    stmt = select(IcalFeed).where(IcalFeed.unit_id == unit.id, IcalFeed.is_active)
    return list(db.scalars(stmt.order_by(IcalFeed.created_at)))


def _get_feed(db: Session, ctx: Context, feed_id: uuid.UUID) -> IcalFeed:
    feed = db.scalar(
        select(IcalFeed).where(
            IcalFeed.id == feed_id,
            IcalFeed.business_id == ctx.business_id,
            IcalFeed.is_active,
            IcalFeed.property_id.in_(visible_properties(ctx).with_only_columns(Property.id)),
        )
    )
    if feed is None:
        raise HTTPException(404, "Not found")
    return feed


@router.get("/properties/{property_id}/units/{unit_id}/ical")
def read_ical(property_id: uuid.UUID, unit_id: uuid.UUID, ctx: Admin, db: Db) -> IcalOut:
    unit = get_unit(db, ctx, property_id, unit_id)
    db.execute(
        insert(IcalExport)
        .values(
            unit_id=unit.id,
            business_id=unit.business_id,
            property_id=unit.property_id,
            token=new_qr_token(),
        )
        .on_conflict_do_nothing()
    )
    db.commit()
    token = db.scalar(select(IcalExport.token).where(IcalExport.unit_id == unit.id))
    address = get_settings().public_app_url
    return IcalOut(
        export_url=f"{str(address).rstrip('/')}/api/ical/{token}.ics",
        reachable=address.scheme == "https" and address.host not in ("localhost", "127.0.0.1"),
        sync_minutes=get_settings().ical_sync_minutes,
        feeds=[_feed_out(f) for f in _active_feeds(db, unit)],
    )


@router.post("/properties/{property_id}/units/{unit_id}/ical/replace", status_code=204)
def replace_export(property_id: uuid.UUID, unit_id: uuid.UUID, ctx: Admin, db: Db) -> None:
    """The old link stops working."""
    unit = get_unit(db, ctx, property_id, unit_id, lock=True)
    token = new_qr_token()
    db.execute(
        insert(IcalExport)
        .values(
            unit_id=unit.id,
            business_id=unit.business_id,
            property_id=unit.property_id,
            token=token,
        )
        .on_conflict_do_update(index_elements=[IcalExport.unit_id], set_={"token": token})
    )
    log_change(
        db, ctx, "ical.link_replaced", "unit", unit.id, {"property_id": str(unit.property_id)}
    )
    db.commit()


@router.post("/properties/{property_id}/units/{unit_id}/ical/feeds", status_code=201)
def add_feed(
    property_id: uuid.UUID, unit_id: uuid.UUID, body: FeedIn, ctx: Admin, db: Db
) -> FeedOut:
    unit = get_unit(db, ctx, property_id, unit_id, lock=True)
    feeds = _active_feeds(db, unit)
    if any(f.url == body.url for f in feeds):
        raise HTTPException(409, "This calendar is already linked to this unit.")
    if len(feeds) >= MAX_FEEDS:
        raise HTTPException(409, f"A unit can have at most {MAX_FEEDS} calendars.")
    own = select(IcalExport.token).where(IcalExport.business_id == ctx.business_id)
    if any(token in body.url for token in db.scalars(own)):
        raise HTTPException(422, "This is LIVORAA's own link. Use the other platform's link.")
    feed = IcalFeed(
        id=uuid.uuid4(),
        business_id=unit.business_id,
        property_id=unit.property_id,
        unit_id=unit.id,
        source=body.source.value,
        url=body.url,
    )
    db.add(feed)
    log_change(
        db,
        ctx,
        "ical.feed_added",
        "unit",
        unit.id,
        {"property_id": str(unit.property_id), "booking_source": feed.source},
    )
    db.commit()
    sync_feed(feed.id)
    db.refresh(feed)
    return _feed_out(feed)


@router.post("/ical/feeds/{feed_id}/sync")
def sync_now(feed_id: uuid.UUID, ctx: Admin, db: Db) -> FeedOut:
    feed = _get_feed(db, ctx, feed_id)
    if feed.last_attempt_at and feed.last_attempt_at > datetime.now(UTC) - MANUAL_GAP:
        raise HTTPException(429, "This calendar was just read. Try again in a minute.")
    # Let go of the connection while the other website answers.
    db.rollback()
    sync_feed(feed_id)
    db.expire_all()
    return _feed_out(_get_feed(db, ctx, feed_id))


@router.post("/ical/feeds/{feed_id}/remove", status_code=204)
def remove_feed(feed_id: uuid.UUID, ctx: Admin, db: Db) -> None:
    """Frees the dates this calendar was holding. Bookings made from it stay."""
    feed = _get_feed(db, ctx, feed_id)
    unit = get_unit(db, ctx, feed.property_id, feed.unit_id, lock=True)
    feed.is_active = False
    today = local_today(db.get_one(Property, feed.property_id))
    entries = db.scalars(
        select(CalendarEntry).where(
            CalendarEntry.feed_id == feed.id,
            CalendarEntry.status.in_(LIVE),
            CalendarEntry.end_date > today,
        )
    ).all()
    for entry in entries:
        entry.alert = None
        if entry.kind == EntryKind.IMPORT:
            entry.status = "cancelled"
            entry.overlapping = False
    log_change(
        db,
        ctx,
        "ical.feed_removed",
        "unit",
        unit.id,
        {"property_id": str(unit.property_id), "booking_source": feed.source},
    )
    recheck_conflicts(db, unit.id)
    db.commit()


@public.get("/ical/{token}.ics", include_in_schema=False)
def export_calendar(token: str, db: Db) -> Response:
    """Read by Airbnb, Booking.com and others. No sign-in, so it shows dates only.

    Only LIVORAA's own bookings and blocks: passing on imported events would send a platform's own
    dates back to it, and they could then never be freed.
    """
    unit = db.scalar(
        select(Unit)
        .join(IcalExport, IcalExport.unit_id == Unit.id)
        .join(Property, Property.id == Unit.property_id)
        .join(Business, Business.id == Unit.business_id)
        .where(
            IcalExport.token == token.replace("\x00", ""),
            Unit.is_active,
            Property.is_active,
            Business.is_active,
        )
    )
    if unit is None:
        raise HTTPException(404, "Not found")
    prop = db.get_one(Property, unit.property_id)
    rows = db.scalars(
        select(CalendarEntry)
        .where(
            CalendarEntry.unit_id == unit.id,
            CalendarEntry.status.in_(LIVE),
            CalendarEntry.feed_id.is_(None),
            CalendarEntry.end_date > local_today(prop),
        )
        .order_by(CalendarEntry.start_date)
    )
    events = [
        (str(e.id), e.start_date, e.end_date, e.kind == EntryKind.BLOCK, e.updated_at) for e in rows
    ]
    return Response(ical.write(events), media_type="text/calendar; charset=utf-8")
