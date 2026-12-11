"""Bookings, date blocks, the calendar and calendar conflicts."""

import uuid
from collections.abc import Sequence
from datetime import date, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import ColumnElement, Date, and_, cast, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import Context, Db, require
from app.api.properties import log_change
from app.api.schemas import (
    AlertOut,
    AvailableUnitOut,
    BlockIn,
    BlockPatch,
    BookingIn,
    BookingPatch,
    BookingsPage,
    CalendarOut,
    Day,
    EntryOut,
    HistoryOut,
    ReasonIn,
    SummaryOut,
)
from app.core.permissions import Capability, capabilities_for
from app.models import (
    AuditLog,
    CalendarEntry,
    EntryKind,
    EntryStatus,
    Payment,
    PaymentKind,
    Property,
    Unit,
    User,
)
from app.models.calendar import LIVE
from app.services import audit
from app.services.bookings import (
    bookable_unit,
    get_entry,
    local_today,
    next_number,
    no_overlap,
    place,
    recheck_conflicts,
    reference,
    visible_entries,
)
from app.services.money import due_bookings, figures_for
from app.services.scope import get_property, visible_properties

router = APIRouter(prefix="/api", tags=["bookings"])

Viewer = Annotated[Context, Depends(require(Capability.BOOKING_VIEW))]
Creator = Annotated[Context, Depends(require(Capability.BOOKING_CREATE))]
Manager = Annotated[Context, Depends(require(Capability.BOOKING_MANAGE))]

MAX_DAYS = 62
# Owner decision 2026-12-10: stays may be entered up to two years late, and booked two years ahead.
DAYS_BACK = 730
DAYS_AHEAD = 730
PAGE = 50
OPEN = ("confirmed", "checked_in")
# What reception may change on a booking (PRD section 4: "limited edits").
LIMITED_FIELDS = {"guest_name", "guest_phone", "guests_count", "notes"}
MAY_BE_EMPTY = {"guest_phone", "total_amount", "notes"}
# Log entries can never be removed, so a guest's name and phone are recorded as "changed" only.
PRIVATE = {"guest_name", "guest_phone"}
TABS = {
    "in_house": ("checked_in",),
    "cancelled": ("cancelled", "no_show"),
}


def _out(entry: CalendarEntry) -> EntryOut:
    return EntryOut.model_validate(entry).model_copy(update={"reference": reference(entry)})


def _with_money(db: Session, entries: Sequence[CalendarEntry]) -> list[EntryOut]:
    """Bookings with what was received and what is still due (one extra query in all)."""
    figures = figures_for(db, entries)
    return [
        _out(e).model_copy(
            update={"received": figures[e.id].gross, "balance": figures[e.id].balance}
        )
        for e in entries
    ]


def _plain(value: object) -> object:
    return None if value is None else str(value)


def _property_today() -> Any:
    """Each booking's property's own date today, inside a query."""
    return (
        select(cast(func.timezone(Property.timezone, func.now()), Date))
        .where(Property.id == CalendarEntry.property_id)
        .correlate(CalendarEntry)
        .scalar_subquery()
    )


def _tab(tab: str) -> ColumnElement[bool]:
    """A confirmed stay whose check-out day has gone by is a past stay: it belongs with completed
    stays, not Upcoming, even before check-out is recorded (owner decision 2026-12-10). A stay
    leaving today is still today's departure."""
    status = CalendarEntry.status
    if tab == "upcoming":
        return and_(status == "confirmed", CalendarEntry.end_date >= _property_today())
    if tab == "completed":
        past = and_(status == "confirmed", CalendarEntry.end_date < _property_today())
        return or_(status == "checked_out", past)
    return status.in_(TABS[tab])


def _check_window(start: date, prop: Property) -> None:
    if not -DAYS_BACK <= (start - local_today(prop)).days <= DAYS_AHEAD:
        raise HTTPException(
            422, "Check-in must be within the last two years or the next two years."
        )


def _check_dates(start: date, end: date) -> None:
    if end <= start:
        raise HTTPException(422, "Check-out must be after check-in.")
    if (end - start).days > 366:
        raise HTTPException(422, "Choose at most one year.")


def _set(entry: CalendarEntry, changes: dict[str, Any]) -> dict[str, Any]:
    """Apply changed fields and return what to log."""
    diff: dict[str, Any] = {}
    for field, value in changes.items():
        before = getattr(entry, field)
        if before == value:
            continue
        setattr(entry, field, value)
        if field in PRIVATE:
            diff[field] = "changed"
        elif field in ("notes", "reason"):
            diff[field] = audit.text_change(before, value)
        else:
            diff[field] = [_plain(before), _plain(value)]
    return diff


def _patch(db: Session, ctx: Context, entry: CalendarEntry, changes: dict[str, Any]) -> None:
    """Shared by bookings and blocks: check for clashes, save, log, recheck conflicts."""
    for field, value in changes.items():
        if value is None and field not in MAY_BE_EMPTY:
            raise HTTPException(422, f"{field} cannot be empty")
    old_unit = entry.unit_id
    unit_id = changes.get("unit_id", old_unit)
    start = changes.get("start_date", entry.start_date)
    end = changes.get("end_date", entry.end_date)
    _check_dates(start, end)
    if unit_id != old_unit:
        bookable_unit(db, ctx, changes.get("property_id", entry.property_id), unit_id)
    elif changes.get("property_id", entry.property_id) != entry.property_id:
        raise HTTPException(422, "Choose a unit in that property.")
    moved = (unit_id, start, end) != (old_unit, entry.start_date, entry.end_date)
    if moved:
        with no_overlap(db, unit_id, start, end, ignore=entry.id):
            diff = _set(entry, changes)
    else:
        diff = _set(entry, changes)
    if entry.alert == "dates_changed" and (start, end) == (
        entry.external_start,
        entry.external_end,
    ):
        entry.alert = None
    if diff:
        details = {k: v for k, v in diff.items() if k not in ("property_id", "unit_id")}
        if "unit_id" in diff:
            details["moved"] = diff["unit_id"]
        log_change(db, ctx, f"{entry.kind}.updated", entry.kind, entry.id, place(entry) | details)
    if moved:
        for unit in {old_unit, unit_id}:
            recheck_conflicts(db, unit)
    db.commit()
    db.refresh(entry)


# --- Reading --------------------------------------------------------------------------------


@router.get("/calendar")
def read_calendar(
    ctx: Viewer,
    db: Db,
    start: date,
    days: Annotated[int, Query(ge=1, le=MAX_DAYS)] = 14,
    property_id: uuid.UUID | None = None,
) -> CalendarOut:
    """Everything that touches these nights, in every property this person may see."""
    try:
        end = start + timedelta(days=days)
    except OverflowError as exc:
        raise HTTPException(422, "Choose another date.") from exc
    stmt = visible_entries(ctx).where(
        CalendarEntry.status.in_(LIVE),
        CalendarEntry.start_date < end,
        CalendarEntry.end_date > start,
    )
    if property_id is not None:
        stmt = stmt.where(CalendarEntry.property_id == get_property(db, ctx, property_id).id)
    entries = db.scalars(stmt.order_by(CalendarEntry.start_date, CalendarEntry.id)).all()
    return CalendarOut(start=start, end=end, entries=[_out(e) for e in entries])


@router.get("/availability", response_model=list[AvailableUnitOut])
def read_availability(
    ctx: Creator, db: Db, property_id: uuid.UUID, start: date, end: date
) -> list[Unit]:
    prop = get_property(db, ctx, property_id)
    _check_dates(start, end)
    taken = select(CalendarEntry.unit_id).where(
        CalendarEntry.property_id == prop.id,
        CalendarEntry.status.in_(LIVE),
        CalendarEntry.overlapping.is_(False),
        CalendarEntry.start_date < end,
        CalendarEntry.end_date > start,
    )
    stmt = (
        select(Unit)
        .where(
            Unit.business_id == ctx.business_id,
            Unit.property_id == prop.id,
            Unit.is_active,
            Unit.id.not_in(taken),
        )
        .order_by(Unit.name)
    )
    return list(db.scalars(stmt)) if prop.is_active else []


def _matches(text: str) -> ColumnElement[bool]:
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    options: list[ColumnElement[bool]] = [
        CalendarEntry.guest_name.ilike(f"%{escaped}%", escape="\\")
    ]
    number = text.upper().removeprefix("LV-").strip()
    if number.isascii() and number.isdigit() and len(number) < 10:
        options.append(CalendarEntry.number == int(number))
    digits = "".join(c for c in text if c.isascii() and c.isdigit())
    if len(digits) >= 4:
        options.append(CalendarEntry.guest_phone.contains(digits[-10:]))
    return or_(*options)


@router.get("/bookings")
def list_bookings(
    ctx: Viewer,
    db: Db,
    tab: Annotated[
        str, Query(pattern="^(upcoming|in_house|completed|cancelled|due|vouchers)$")
    ] = "upcoming",
    q: Annotated[str, Query(max_length=120)] = "",
    property_id: uuid.UUID | None = None,
    checkin_from: Day | None = None,
    checkin_to: Day | None = None,
    offset: Annotated[int, Query(ge=0, le=100_000)] = 0,
) -> BookingsPage:
    """A search looks through every tab, except `vouchers`: every booking that has a voucher (not
    cancelled or no-show), newest check-in first, searchable and filterable by check-in date."""
    stmt = visible_entries(ctx).where(CalendarEntry.kind == EntryKind.BOOKING.value)
    if property_id is not None:
        stmt = stmt.where(CalendarEntry.property_id == get_property(db, ctx, property_id).id)
    if checkin_from is not None:
        stmt = stmt.where(CalendarEntry.start_date >= checkin_from)
    if checkin_to is not None:
        stmt = stmt.where(CalendarEntry.start_date <= checkin_to)
    query = q.replace("\x00", "").strip()
    if tab == "vouchers":
        stmt = stmt.where(CalendarEntry.status.in_(LIVE))
        if query:
            stmt = stmt.where(_matches(query))
    elif query:
        stmt = stmt.where(_matches(query))
    elif tab == "due":
        # Live bookings with a known amount not yet fully received (app.services.money).
        stmt = stmt.where(
            CalendarEntry.id.in_(due_bookings(ctx).with_only_columns(CalendarEntry.id))
        )
    else:
        stmt = stmt.where(_tab(tab))
    soonest_first = tab in ("upcoming", "in_house", "due") and not query
    order = CalendarEntry.start_date.asc() if soonest_first else CalendarEntry.start_date.desc()
    rows = db.scalars(
        stmt.order_by(order, CalendarEntry.number).offset(offset).limit(PAGE + 1)
    ).all()
    return BookingsPage(bookings=_with_money(db, rows[:PAGE]), more=len(rows) > PAGE)


@router.get("/bookings/summary")
def bookings_summary(ctx: Viewer, db: Db) -> SummaryOut:
    """Real figures for the overview. "Today" is each property's own date."""
    arrivals: list[CalendarEntry] = []
    departures: list[CalendarEntry] = []
    total = 0
    for prop in db.scalars(visible_properties(ctx).where(Property.is_active)).all():
        today = local_today(prop)
        base = visible_entries(ctx).where(
            CalendarEntry.property_id == prop.id,
            CalendarEntry.kind == EntryKind.BOOKING.value,
        )
        live = base.where(CalendarEntry.status.in_(LIVE)).order_by(CalendarEntry.number)
        arrivals += db.scalars(live.where(CalendarEntry.start_date == today))
        departures += db.scalars(live.where(CalendarEntry.end_date == today))
        current = base.where(
            CalendarEntry.status.in_(OPEN), CalendarEntry.end_date >= today
        ).with_only_columns(CalendarEntry.id)
        total += db.scalar(select(func.count()).select_from(current.subquery())) or 0
    return SummaryOut(
        arrivals=_with_money(db, arrivals),
        departures=_with_money(db, departures),
        open_bookings=total,
    )


@router.get("/bookings/{entry_id}")
def read_booking(entry_id: uuid.UUID, ctx: Viewer, db: Db) -> EntryOut:
    return _with_money(db, [get_entry(db, ctx, entry_id, EntryKind.BOOKING)])[0]


@router.get("/bookings/{entry_id}/history")
def booking_history(entry_id: uuid.UUID, ctx: Viewer, db: Db) -> list[HistoryOut]:
    entry = get_entry(db, ctx, entry_id, EntryKind.BOOKING)
    rows = db.execute(
        select(AuditLog, User.full_name)
        .outerjoin(
            User,
            (User.id == AuditLog.actor_user_id) & (User.business_id == AuditLog.business_id),
        )
        .where(
            AuditLog.business_id == ctx.business_id,
            # The booking's own changes and the money recorded on it.
            or_(
                AuditLog.entity_id == entry.id,
                AuditLog.entity_id.in_(
                    select(Payment.id).where(
                        Payment.business_id == ctx.business_id, Payment.booking_id == entry.id
                    )
                ),
            ),
        )
        .order_by(AuditLog.id.desc())
        .limit(200)
    ).all()
    properties = visible_properties(ctx).with_only_columns(Property.id)
    units = {
        str(id_): name
        for id_, name in db.execute(
            select(Unit.id, Unit.name).where(
                Unit.business_id == ctx.business_id, Unit.property_id.in_(properties)
            )
        )
    }
    sees_money = Capability.MONEY_VIEW in capabilities_for(ctx.role)
    out = []
    for log, name in rows:
        # Channel payouts and commissions are for people who may see the business's margins.
        money_detail = log.details.get("kind") != PaymentKind.GUEST.value
        if log.action.startswith("payment.") and money_detail and not sees_money:
            continue
        hidden = ("property_id", "unit_id", "reference", "booking_id")
        details = {k: v for k, v in log.details.items() if k not in hidden}
        if isinstance(details.get("moved"), list):
            details["moved"] = [units.get(str(u), "Another unit") for u in details["moved"]]
        out.append(
            HistoryOut(
                id=log.id,
                action=log.action,
                actor_name=name,
                details=details,
                created_at=log.created_at,
            )
        )
    return out


# --- Bookings -------------------------------------------------------------------------------


@router.post("/bookings", status_code=201)
def create_booking(body: BookingIn, ctx: Creator, db: Db) -> EntryOut:
    prop, unit = bookable_unit(db, ctx, body.property_id, body.unit_id)
    _check_dates(body.start_date, body.end_date)
    _check_window(body.start_date, prop)
    # Entered after the stay began: a late record of a past or current stay. When it was entered
    # is the log entry's own time (and the booking's created_at), kept apart from the stay dates.
    entered_late = body.start_date < local_today(prop)
    values = body.model_dump(exclude={"import_id"}) | {"source": body.source.value}
    if body.import_id is None:
        entry = CalendarEntry(
            id=uuid.uuid4(), business_id=ctx.business_id, kind=EntryKind.BOOKING.value, **values
        )
    else:
        entry = get_entry(db, ctx, body.import_id, EntryKind.IMPORT, lock=True)
        if entry.unit_id != unit.id or entry.status != EntryStatus.CONFIRMED:
            raise HTTPException(409, "That calendar event is no longer there.")
        if (entry.start_date, entry.end_date) != (body.start_date, body.end_date):
            raise HTTPException(422, "Use the dates of the calendar event.")
    with no_overlap(db, unit.id, body.start_date, body.end_date, ignore=body.import_id):
        number = next_number(db, ctx.business_id)
        # An outside calendar's hold becomes the booking itself, so its dates are never free
        # in between.
        entry.kind = EntryKind.BOOKING.value
        entry.number = number
        entry.created_by = ctx.user.id
        entry.overlapping = False
        entry.alert = None
        for field, value in values.items():
            setattr(entry, field, value)
        db.add(entry)
    log_change(
        db,
        ctx,
        "booking.created",
        "booking",
        entry.id,
        place(entry)
        | {
            "start_date": _plain(entry.start_date),
            "end_date": _plain(entry.end_date),
            "guests_count": entry.guests_count,
            "booking_source": entry.source,
            "total_amount": _plain(entry.total_amount),
            "notes": audit.hide_private(entry.notes),
            "entered_late": entered_late,
        },
    )
    recheck_conflicts(db, unit.id)
    db.commit()
    db.refresh(entry)
    return _out(entry)


@router.patch("/bookings/{entry_id}")
def update_booking(entry_id: uuid.UUID, body: BookingPatch, ctx: Creator, db: Db) -> EntryOut:
    changes = body.model_dump(exclude_unset=True)
    entry = get_entry(
        db, ctx, entry_id, EntryKind.BOOKING, lock=True, also_lock=changes.get("unit_id")
    )
    limited = Capability.BOOKING_MANAGE not in capabilities_for(ctx.role)
    if limited and set(changes) - LIMITED_FIELDS:
        raise HTTPException(403, "Only a manager or owner can change this.")
    if entry.status not in OPEN:
        raise HTTPException(409, "This booking is closed, so it cannot be changed.")
    if body.source is not None:
        changes["source"] = body.source.value
    new_start = changes.get("start_date")
    if new_start is not None and new_start != entry.start_date:
        _check_window(new_start, db.get_one(Property, entry.property_id))
    _patch(db, ctx, entry, changes)
    return _out(entry)


def _close(
    db: Session, ctx: Context, entry: CalendarEntry, status: EntryStatus, reason: str | None = None
) -> None:
    before = entry.status
    entry.status = status.value
    entry.alert = None
    entry.alert_dismissed = False
    details = place(entry) | {"status": [before, status.value]}
    if reason is not None:
        entry.reason = reason
        details["reason"] = audit.hide_private(reason)
    log_change(db, ctx, f"{entry.kind}.{status.value}", entry.kind, entry.id, details)
    recheck_conflicts(db, entry.unit_id)
    db.commit()
    db.refresh(entry)


@router.post("/bookings/{entry_id}/cancel")
def cancel_booking(entry_id: uuid.UUID, body: ReasonIn, ctx: Manager, db: Db) -> EntryOut:
    entry = get_entry(db, ctx, entry_id, EntryKind.BOOKING, lock=True)
    if entry.status != EntryStatus.CONFIRMED:
        raise HTTPException(409, "Only a confirmed booking can be cancelled.")
    _close(db, ctx, entry, EntryStatus.CANCELLED, body.reason)
    return _out(entry)


@router.post("/bookings/{entry_id}/no-show")
def mark_no_show(entry_id: uuid.UUID, ctx: Manager, db: Db) -> EntryOut:
    entry = get_entry(db, ctx, entry_id, EntryKind.BOOKING, lock=True)
    if entry.status != EntryStatus.CONFIRMED:
        raise HTTPException(409, "Only a confirmed booking can be marked as a no-show.")
    if entry.start_date > local_today(db.get_one(Property, entry.property_id)):
        raise HTTPException(422, "A no-show can be marked from the check-in date.")
    _close(db, ctx, entry, EntryStatus.NO_SHOW)
    return _out(entry)


# --- Date blocks ----------------------------------------------------------------------------


@router.post("/blocks", status_code=201)
def create_block(body: BlockIn, ctx: Manager, db: Db) -> EntryOut:
    _, unit = bookable_unit(db, ctx, body.property_id, body.unit_id)
    _check_dates(body.start_date, body.end_date)
    entry = CalendarEntry(
        id=uuid.uuid4(),
        business_id=ctx.business_id,
        kind=EntryKind.BLOCK.value,
        created_by=ctx.user.id,
        **body.model_dump(),
    )
    with no_overlap(db, unit.id, body.start_date, body.end_date):
        db.add(entry)
    log_change(
        db,
        ctx,
        "block.created",
        "block",
        entry.id,
        place(entry)
        | {
            "start_date": _plain(entry.start_date),
            "end_date": _plain(entry.end_date),
            "reason": audit.hide_private(entry.reason),
        },
    )
    recheck_conflicts(db, unit.id)
    db.commit()
    db.refresh(entry)
    return _out(entry)


def _open_block(db: Session, ctx: Context, entry_id: uuid.UUID) -> CalendarEntry:
    entry = get_entry(db, ctx, entry_id, EntryKind.BLOCK, lock=True)
    if entry.status != EntryStatus.CONFIRMED:
        raise HTTPException(409, "These dates are no longer blocked.")
    return entry


@router.patch("/blocks/{entry_id}")
def update_block(entry_id: uuid.UUID, body: BlockPatch, ctx: Manager, db: Db) -> EntryOut:
    entry = _open_block(db, ctx, entry_id)
    _patch(db, ctx, entry, body.model_dump(exclude_unset=True))
    return _out(entry)


@router.post("/blocks/{entry_id}/remove")
def remove_block(entry_id: uuid.UUID, ctx: Manager, db: Db) -> EntryOut:
    entry = _open_block(db, ctx, entry_id)
    _close(db, ctx, entry, EntryStatus.CANCELLED)
    return _out(entry)


# --- Conflicts ------------------------------------------------------------------------------


@router.get("/conflicts")
def list_conflicts(ctx: Viewer, db: Db) -> list[AlertOut]:
    """Open alerts from outside calendars, with what each one clashes with."""
    out = []
    rows = db.scalars(
        visible_entries(ctx)
        .where(
            CalendarEntry.alert.is_not(None),
            CalendarEntry.alert_dismissed.is_(False),
            CalendarEntry.status.in_(LIVE),
            CalendarEntry.end_date >= func.current_date(),
        )
        .order_by(CalendarEntry.start_date, CalendarEntry.id)
    ).all()
    for entry in rows:
        clashes = db.scalars(
            visible_entries(ctx)
            .where(
                CalendarEntry.unit_id == entry.unit_id,
                CalendarEntry.id != entry.id,
                CalendarEntry.status.in_(LIVE),
                CalendarEntry.overlapping.is_(False),
                CalendarEntry.start_date < entry.end_date,
                CalendarEntry.end_date > entry.start_date,
            )
            .order_by(CalendarEntry.start_date)
        ).all()
        out.append(
            AlertOut(
                entry=_out(entry),
                clashes=[_out(c) for c in clashes] if entry.alert == "overlap" else [],
                external_start=entry.external_start,
                external_end=entry.external_end,
            )
        )
    return out


@router.post("/conflicts/{entry_id}/dismiss", status_code=204)
def dismiss_conflict(entry_id: uuid.UUID, ctx: Manager, db: Db) -> None:
    entry = get_entry(db, ctx, entry_id, EntryKind.IMPORT, EntryKind.BOOKING, lock=True)
    if entry.alert is None:
        raise HTTPException(409, "This has already been resolved.")
    if not entry.alert_dismissed:
        entry.alert_dismissed = True
        details = place(entry) | {"alert": entry.alert}
        log_change(db, ctx, "conflict.dismissed", entry.kind, entry.id, details)
    db.commit()
