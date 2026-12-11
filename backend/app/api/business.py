"""The business's own brand and contact details, printed on booking vouchers. Owner only."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from sqlalchemy import select

from app.api.deps import Context, Db, require
from app.api.properties import log_change
from app.api.schemas import BusinessOut, BusinessPatch
from app.core.permissions import Capability
from app.models import Business

router = APIRouter(prefix="/api/business", tags=["business"])

Owner = Annotated[Context, Depends(require(Capability.BUSINESS_MANAGE))]


@router.get("", response_model=BusinessOut)
def read_business(ctx: Owner) -> Business:
    return ctx.business


@router.patch("", response_model=BusinessOut)
def update_business(body: BusinessPatch, ctx: Owner, db: Db) -> Business:
    business = db.scalars(
        select(Business).where(Business.id == ctx.business_id).with_for_update()
    ).one()
    diff: dict[str, Any] = {}
    for field, value in body.model_dump(exclude_unset=True).items():
        before = getattr(business, field)
        if before != value:
            setattr(business, field, value)
            # The business's public contact details, not personal data: values are logged.
            diff[field] = [before, value]
    if diff:
        log_change(db, ctx, "business.updated", "business", business.id, diff)
    db.commit()
    return business
