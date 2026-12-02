"""Cities, properties and units."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Context, Db, require
from app.api.schemas import (
    CityIn,
    CityOut,
    PropertyIn,
    PropertyOut,
    PropertyPatch,
    UnitIn,
    UnitOut,
    UnitPatch,
)
from app.core.permissions import Capability, capabilities_for
from app.models import City, Property, Role, Unit
from app.services import audit
from app.services.scope import get_property, visible_properties

router = APIRouter(prefix="/api", tags=["properties"])

Viewer = Annotated[Context, Depends(require(Capability.PROPERTY_VIEW))]
Editor = Annotated[Context, Depends(require(Capability.PROPERTY_EDIT))]
Admin = Annotated[Context, Depends(require(Capability.PROPERTY_ADMIN))]
Creator = Annotated[Context, Depends(require(Capability.PROPERTY_CREATE))]
CityManager = Annotated[Context, Depends(require(Capability.CITY_MANAGE))]


def _plain(value: object) -> object:
    return str(value) if isinstance(value, uuid.UUID) else value


def _apply(obj: object, changes: dict[str, Any]) -> dict[str, Any]:
    """Set changed fields and return {field: [before, after]} for the audit log."""
    diff: dict[str, Any] = {}
    for field, value in changes.items():
        if value is None:
            raise HTTPException(422, f"{field} cannot be empty")
        before = getattr(obj, field)
        if before != value:
            setattr(obj, field, value)
            diff[field] = [_plain(before), _plain(value)]
    return diff


def _log(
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
    """The city must be one the caller can see: own business, and in scope for non-owners."""
    stmt = select(City.id).where(City.id == city_id, City.business_id == ctx.business_id)
    if ctx.role != Role.OWNER:
        stmt = stmt.where(City.id.in_(visible_properties(ctx).with_only_columns(Property.city_id)))
    if db.scalar(stmt) is None:
        raise HTTPException(422, "City not found")


def _guard_activation(ctx: Context, changes: dict[str, Any]) -> None:
    if "is_active" in changes and Capability.PROPERTY_ADMIN not in capabilities_for(ctx.role):
        raise HTTPException(403, "Only an owner can activate or deactivate this")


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
    _log(db, ctx, "city.created", "city", city.id, body.model_dump())
    db.commit()
    return city


@router.get("/properties", response_model=list[PropertyOut])
def list_properties(ctx: Viewer, db: Db) -> list[Property]:
    return list(db.scalars(visible_properties(ctx).order_by(Property.name)))


@router.post("/properties", response_model=PropertyOut, status_code=201)
def create_property(body: PropertyIn, ctx: Creator, db: Db) -> Property:
    _require_city(db, ctx, body.city_id)
    prop = Property(business_id=ctx.business_id, **body.model_dump())
    db.add(prop)
    db.flush()
    _log(db, ctx, "property.created", "property", prop.id, body.model_dump(mode="json"))
    db.commit()
    return prop


@router.get("/properties/{property_id}", response_model=PropertyOut)
def read_property(property_id: uuid.UUID, ctx: Viewer, db: Db) -> Property:
    return get_property(db, ctx, property_id)


@router.patch("/properties/{property_id}", response_model=PropertyOut)
def update_property(property_id: uuid.UUID, body: PropertyPatch, ctx: Editor, db: Db) -> Property:
    prop = get_property(db, ctx, property_id, lock=True)
    changes = body.model_dump(exclude_unset=True)
    _guard_activation(ctx, changes)
    if body.city_id is not None:
        _require_city(db, ctx, body.city_id)
    diff = _apply(prop, changes)
    if diff:
        _log(db, ctx, "property.updated", "property", prop.id, diff)
    db.commit()
    return prop


@router.get("/properties/{property_id}/units", response_model=list[UnitOut])
def list_units(property_id: uuid.UUID, ctx: Viewer, db: Db) -> list[Unit]:
    prop = get_property(db, ctx, property_id)
    return list(
        db.scalars(
            select(Unit)
            .where(Unit.business_id == ctx.business_id, Unit.property_id == prop.id)
            .order_by(Unit.name)
        )
    )


@router.post("/properties/{property_id}/units", response_model=UnitOut, status_code=201)
def create_unit(property_id: uuid.UUID, body: UnitIn, ctx: Admin, db: Db) -> Unit:
    prop = get_property(db, ctx, property_id)
    unit = Unit(
        business_id=ctx.business_id,
        property_id=prop.id,
        name=body.name,
        kind=body.kind.value,
    )
    db.add(unit)
    db.flush()
    _log(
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
    prop = get_property(db, ctx, property_id)
    unit = db.scalar(
        select(Unit)
        .where(
            Unit.id == unit_id,
            Unit.property_id == prop.id,
            Unit.business_id == ctx.business_id,
        )
        .with_for_update()
    )
    if unit is None:
        raise HTTPException(404, "Not found")
    changes = body.model_dump(exclude_unset=True, mode="json")
    _guard_activation(ctx, changes)
    diff = _apply(unit, changes)
    if diff:
        _log(db, ctx, "unit.updated", "unit", unit.id, diff)
    db.commit()
    return unit
