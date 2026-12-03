"""Cities, properties and units."""

import io
import uuid
from datetime import time
from decimal import Decimal
from enum import Enum
from typing import Annotated, Any

import segno
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Context, Db, require
from app.api.schemas import (
    CityIn,
    CityOut,
    CityPatch,
    PropertyIn,
    PropertyOut,
    PropertyPatch,
    QrOut,
    UnitIn,
    UnitOut,
    UnitPatch,
    UnitStatusIn,
)
from app.core.config import get_settings
from app.core.permissions import Capability, capabilities_for
from app.core.security import new_qr_token
from app.models import City, Property, Role, Unit
from app.services import audit
from app.services.bookings import upcoming_count
from app.services.scope import get_property, get_unit, visible_properties, visible_units
from app.services.unit_status import set_status

router = APIRouter(prefix="/api", tags=["properties"])

Viewer = Annotated[Context, Depends(require(Capability.PROPERTY_VIEW))]
Editor = Annotated[Context, Depends(require(Capability.PROPERTY_EDIT))]
Admin = Annotated[Context, Depends(require(Capability.PROPERTY_ADMIN))]
Creator = Annotated[Context, Depends(require(Capability.PROPERTY_CREATE))]
CityManager = Annotated[Context, Depends(require(Capability.CITY_MANAGE))]
StatusSetter = Annotated[Context, Depends(require(Capability.UNIT_STATUS))]
QrViewer = Annotated[Context, Depends(require(Capability.QR_VIEW))]

# Identity, tax and active/inactive are the owner's; managers edit operational details.
PROPERTY_OWNER_FIELDS = {"name", "city_id", "timezone", "is_active"}
UNIT_OWNER_FIELDS = {"name", "kind", "is_active", "tax_rate"}
REQUIRED = PROPERTY_OWNER_FIELDS | {"kind", "amenities", "state"}
# Recorded as "changed" only, because log entries can never be removed: personal contact
# details, and check-in instructions, which often hold door codes or Wi-Fi passwords.
LOG_WITHOUT_VALUE = {"caretaker_name", "caretaker_phone", "checkin_instructions"}
# Old and new values are recorded with anything that looks private hidden.
FREE_TEXT = {"address", "house_rules"}


def _plain(value: object) -> object:
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, time):
        return value.isoformat()
    return str(value) if isinstance(value, uuid.UUID | Decimal) else value


def _apply(obj: object, changes: dict[str, Any]) -> dict[str, Any]:
    """Set changed fields and return {field: [before, after]} for the audit log."""
    for field, value in changes.items():
        if value is None and field in REQUIRED:
            raise HTTPException(422, f"{field} cannot be empty")
    diff: dict[str, Any] = {}
    for field, new in changes.items():
        value = new.value if isinstance(new, Enum) else new
        before = getattr(obj, field)
        if before != value:
            setattr(obj, field, value)
            if field in LOG_WITHOUT_VALUE:
                diff[field] = "changed"
            elif field in FREE_TEXT:
                diff[field] = audit.text_change(before, value)
            else:
                diff[field] = [_plain(before), _plain(value)]
    return diff


def log_change(
    db: Session,
    ctx: Context,
    action: str,
    entity: str,
    entity_id: uuid.UUID,
    details: dict[str, Any],
) -> None:
    audit.record(
        db,
        business_id=ctx.business_id,
        actor_user_id=ctx.user.id,
        action=action,
        entity_type=entity,
        entity_id=entity_id,
        ip=ctx.ip,
        details=details,
    )


def _require_city(db: Session, ctx: Context, city_id: uuid.UUID) -> None:
    stmt = select(City.id).where(City.id == city_id, City.business_id == ctx.business_id)
    if db.scalar(stmt) is None:
        raise HTTPException(422, "City not found")


def _guard_owner_fields(ctx: Context, changes: dict[str, Any], owner_only: set[str]) -> None:
    if Capability.PROPERTY_ADMIN not in capabilities_for(ctx.role) and owner_only & set(changes):
        raise HTTPException(403, "Only an owner can change this")


def _require_no_upcoming(count: int, what: str) -> None:
    """Staff would lose sight of these bookings while guests still expect to arrive."""
    if count:
        bookings = "1 booking that has" if count == 1 else f"{count} bookings that have"
        raise HTTPException(409, f"This {what} has {bookings} not ended. Move or cancel first.")


# --- Cities ---------------------------------------------------------------------------------


@router.get("/cities", response_model=list[CityOut])
def list_cities(ctx: Viewer, db: Db) -> list[City]:
    stmt = select(City).where(City.business_id == ctx.business_id).order_by(City.name)
    if ctx.role != Role.OWNER:
        visible = visible_properties(ctx).with_only_columns(Property.city_id)
        stmt = stmt.where(City.id.in_(visible))
    return list(db.scalars(stmt))


@router.post("/cities", response_model=CityOut, status_code=201)
def create_city(body: CityIn, ctx: CityManager, db: Db) -> City:
    city = City(business_id=ctx.business_id, **body.model_dump())
    db.add(city)
    db.flush()
    log_change(db, ctx, "city.created", "city", city.id, body.model_dump())
    db.commit()
    return city


@router.patch("/cities/{city_id}", response_model=CityOut)
def update_city(city_id: uuid.UUID, body: CityPatch, ctx: CityManager, db: Db) -> City:
    city = db.scalar(
        select(City)
        .where(City.id == city_id, City.business_id == ctx.business_id)
        .with_for_update()
    )
    if city is None:
        raise HTTPException(404, "Not found")
    diff = _apply(city, body.model_dump(exclude_unset=True))
    if diff:
        log_change(db, ctx, "city.updated", "city", city.id, diff)
    db.commit()
    return city


# --- Properties -----------------------------------------------------------------------------


@router.get("/properties", response_model=list[PropertyOut])
def list_properties(ctx: Viewer, db: Db) -> list[Property]:
    return list(db.scalars(visible_properties(ctx).order_by(Property.name)))


@router.post("/properties", response_model=PropertyOut, status_code=201)
def create_property(body: PropertyIn, ctx: Creator, db: Db) -> Property:
    _require_city(db, ctx, body.city_id)
    prop = Property(business_id=ctx.business_id, **body.model_dump())
    db.add(prop)
    db.flush()
    log_change(db, ctx, "property.created", "property", prop.id, body.model_dump(mode="json"))
    db.commit()
    return prop


@router.get("/properties/{property_id}", response_model=PropertyOut)
def read_property(property_id: uuid.UUID, ctx: Viewer, db: Db) -> Property:
    return get_property(db, ctx, property_id)


@router.patch("/properties/{property_id}", response_model=PropertyOut)
def update_property(property_id: uuid.UUID, body: PropertyPatch, ctx: Editor, db: Db) -> Property:
    prop = get_property(db, ctx, property_id, lock=True)
    changes = body.model_dump(exclude_unset=True)
    _guard_owner_fields(ctx, changes, PROPERTY_OWNER_FIELDS)
    if body.city_id is not None:
        _require_city(db, ctx, body.city_id)
    if body.is_active is False and prop.is_active:
        _require_no_upcoming(upcoming_count(db, prop), "property")
    diff = _apply(prop, changes)
    if diff:
        log_change(db, ctx, "property.updated", "property", prop.id, diff)
    db.commit()
    return prop


# --- Units ----------------------------------------------------------------------------------


@router.get("/properties/{property_id}/units", response_model=list[UnitOut])
def list_units(property_id: uuid.UUID, ctx: Viewer, db: Db) -> list[Unit]:
    prop = get_property(db, ctx, property_id)
    return list(db.scalars(visible_units(ctx, prop.id).order_by(Unit.name)))


@router.post("/properties/{property_id}/units", response_model=UnitOut, status_code=201)
def create_unit(property_id: uuid.UUID, body: UnitIn, ctx: Admin, db: Db) -> Unit:
    prop = get_property(db, ctx, property_id)
    values = body.model_dump()
    values["kind"] = body.kind.value
    unit = Unit(business_id=ctx.business_id, property_id=prop.id, **values)
    db.add(unit)
    db.flush()
    log_change(
        db,
        ctx,
        "unit.created",
        "unit",
        unit.id,
        body.model_dump(mode="json") | {"property_id": str(prop.id)},
    )
    db.commit()
    return unit


@router.patch("/properties/{property_id}/units/{unit_id}", response_model=UnitOut)
def update_unit(
    property_id: uuid.UUID, unit_id: uuid.UUID, body: UnitPatch, ctx: Editor, db: Db
) -> Unit:
    unit = get_unit(db, ctx, property_id, unit_id, lock=True)
    changes = body.model_dump(exclude_unset=True)
    _guard_owner_fields(ctx, changes, UNIT_OWNER_FIELDS)
    if body.is_active is False and unit.is_active:
        prop = get_property(db, ctx, property_id)
        _require_no_upcoming(upcoming_count(db, prop, unit.id), "unit")
    diff = _apply(unit, changes)
    if diff:
        diff["property_id"] = str(unit.property_id)
        log_change(db, ctx, "unit.updated", "unit", unit.id, diff)
    db.commit()
    return unit


@router.put("/properties/{property_id}/units/{unit_id}/status", response_model=UnitOut)
def change_unit_status(
    property_id: uuid.UUID, unit_id: uuid.UUID, body: UnitStatusIn, ctx: StatusSetter, db: Db
) -> Unit:
    """Manual override (PRD FR-P4): managers and owners."""
    unit = get_unit(db, ctx, property_id, unit_id, lock=True)
    set_status(db, ctx, unit, body.status, note=body.note, source="manual")
    db.commit()
    db.refresh(unit)
    return unit


# --- QR codes -------------------------------------------------------------------------------


def _qr_url(unit: Unit) -> str:
    return f"{str(get_settings().public_app_url).rstrip('/')}/q/{unit.qr_token}"


@router.get("/properties/{property_id}/units/{unit_id}/qr")
def read_qr(
    property_id: uuid.UUID, unit_id: uuid.UUID, ctx: QrViewer, db: Db, response: Response
) -> QrOut:
    unit = get_unit(db, ctx, property_id, unit_id)
    url = _qr_url(unit)
    svg = io.BytesIO()
    segno.make(url, error="m", micro=False).save(
        svg, kind="svg", xmldecl=False, svgns=True, omitsize=True, border=4
    )
    response.headers["Cache-Control"] = "no-store"
    public = get_settings().public_app_url
    return QrOut(
        url=url,
        svg=svg.getvalue().decode(),
        ready_to_print=public.scheme == "https" and public.host not in ("localhost", "127.0.0.1"),
    )


@router.post("/properties/{property_id}/units/{unit_id}/qr/replace", status_code=204)
def replace_qr(property_id: uuid.UUID, unit_id: uuid.UUID, ctx: Admin, db: Db) -> None:
    """Old printed codes stop matching this unit."""
    unit = get_unit(db, ctx, property_id, unit_id, lock=True)
    unit.qr_token = new_qr_token()
    log_change(db, ctx, "unit.qr_replaced", "unit", unit.id, {"property_id": str(unit.property_id)})
    db.commit()
