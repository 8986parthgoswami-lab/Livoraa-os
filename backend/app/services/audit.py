"""Audit trail. Entries join the caller's transaction, so a change and its record
are saved together or not at all. Never put passwords, codes or tokens in details."""

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditLog

# Last line of defence: a field with one of these words in its name is never stored.
_SECRET_WORDS = ("password", "token", "secret", "code", "hash", "document", "storage_key")


def _without_secrets(details: dict[str, Any]) -> dict[str, Any]:
    return {
        key: "hidden" if any(word in key.lower() for word in _SECRET_WORDS) else value
        for key, value in details.items()
    }


def record(
    db: Session,
    *,
    business_id: uuid.UUID,
    actor_user_id: uuid.UUID | None,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID | None,
    ip: str | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    db.add(
        AuditLog(
            business_id=business_id,
            actor_user_id=actor_user_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            ip=ip,
            details=_without_secrets(details or {}),
        )
    )
