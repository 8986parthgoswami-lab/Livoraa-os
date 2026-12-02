"""Tenant and property scoping. Every property-related query must start here."""

import uuid

from fastapi import HTTPException
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.api.deps import Context
from app.core.permissions import Capability, capabilities_for
from app.models import Photo, Property, PropertyAssignment, Role, Unit


def visible_properties(ctx: Context) -> Select[Property]:
    stmt = select(Property).where(Property.business_id == ctx.business_id)
    if ctx.role != Role.OWNER:
        stmt = stmt.join(
            PropertyAssignment,
            (PropertyAssignment.property_id == Property.id)
            & (PropertyAssignment.business_id == Property.business_id),
        ).where(PropertyAssignment.user_id == ctx.user.id, Property.is_active)
    return stmt


def get_property(
    db: Session, ctx: Context, property_id: uuid.UUID, *, lock: bool = False
) -> Property:
    """404 (not 403) when out of scope, so callers cannot probe which IDs exist."""
    stmt = visible_properties(ctx).where(Property.id == property_id)
    if lock:
        stmt = stmt.with_for_update(of=Property)
    prop = db.scalar(stmt)
    if prop is None:
        raise HTTPException(404, "Not found")
    return prop


def visible_units(ctx: Context, property_id: uuid.UUID) -> Select[Unit]:
    """Inactive units are for owners and managers only."""
    stmt = select(Unit).where(Unit.property_id == property_id, Unit.business_id == ctx.business_id)
    if Capability.UNIT_VIEW_INACTIVE not in capabilities_for(ctx.role):
        stmt = stmt.where(Unit.is_active)
    return stmt


def visible_photos(ctx: Context, property_id: uuid.UUID) -> Select[Photo]:
    """Photos of a hidden unit are hidden with it."""
    units = visible_units(ctx, property_id).with_only_columns(Unit.id)
    return select(Photo).where(
        Photo.business_id == ctx.business_id,
        Photo.property_id == property_id,
        Photo.unit_id.is_(None) | Photo.unit_id.in_(units),
    )


def get_unit(
    db: Session,
    ctx: Context,
    property_id: uuid.UUID,
    unit_id: uuid.UUID,
    *,
    lock: bool = False,
) -> Unit:
    prop = get_property(db, ctx, property_id)
    stmt = visible_units(ctx, prop.id).where(Unit.id == unit_id)
    unit = db.scalar(stmt.with_for_update() if lock else stmt)
    if unit is None:
        raise HTTPException(404, "Not found")
    return unit
