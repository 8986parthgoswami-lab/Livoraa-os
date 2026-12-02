"""Tenant and property scoping. Every property-related query must start here."""

import uuid

from fastapi import HTTPException
from sqlalchemy import Select, select
from sqlalchemy.orm import Session

from app.api.deps import Context
from app.models import Property, PropertyAssignment, Role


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
