"""The only place that changes a unit's status.

Milestone 2 has manual override only. Check-in, checkout and task completion (Milestones 4
and 6) must call set_status with their own source, so every change is recorded the same way.
"""

from typing import Any, Literal

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import Context
from app.models import Unit, UnitStatus
from app.services import audit


def set_status(
    db: Session,
    ctx: Context,
    unit: Unit,
    status: UnitStatus,
    *,
    note: str | None,
    source: Literal["manual"],
) -> None:
    """The caller must hold a row lock on the unit."""
    if unit.status == status and unit.status_note == note:
        return
    changed: dict[str, Any] = {}
    if unit.status != status:
        changed["status"] = [unit.status, status.value]
    if unit.status_note != note:
        changed["note"] = audit.text_change(unit.status_note, note)
    unit.status = status.value
    unit.status_note = note
    unit.status_changed_at = func.now()
    audit.record(
        db,
        business_id=ctx.business_id,
        actor_user_id=ctx.user.id,
        action="unit.status_changed",
        entity_type="unit",
        entity_id=unit.id,
        ip=ctx.ip,
        details=changed | {"source": source, "property_id": str(unit.property_id)},
    )
