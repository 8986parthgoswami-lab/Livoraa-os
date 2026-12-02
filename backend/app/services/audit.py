"""Audit trail. Entries join the caller's transaction, so a change and its record
are saved together or not at all. Never put passwords, codes or tokens in details."""

import re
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


# Log entries can never be removed, so hide what people should not have typed. This is a safety
# net: it recognises common patterns, and cannot recognise everything (a guest's name, say).
_PRIVATE_TEXT = [
    # A password word, and the rest of that line.
    re.compile(
        r"(?:pass\s?(?:word|code|key|phrase)|\bpwd\b|\bpin\b|\botp\b|\bcvv\b|\bcode\b"
        r"|\bpass\s*[:=-]|\bkey\s*[:=-]|wi-?fi\s*(?:is\b|[:=-])|पासवर्ड|पिन|कोड|ओटीपी)[^\r\n]*",
        re.IGNORECASE,
    ),
    # A password word written after the value: "4471 is the gate code".
    re.compile(r"\S+\s+is\s+(?:the|our|your|a)\s+[^\r\n]{0,20}\[hidden\]", re.IGNORECASE),
    re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+"),  # email
    re.compile(r"\+?\d(?:[\s().-]{0,2}\d){7,}"),  # phone, Aadhaar or card number
    re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b", re.IGNORECASE),  # PAN
    re.compile(r"\b[A-Z]{1,3}\s?\d{7}\b", re.IGNORECASE),  # passport, voter ID
]


def hide_private(value: str | None) -> str | None:
    if value is not None:
        for pattern in _PRIVATE_TEXT:
            value = pattern.sub("[hidden]", value)
    return value


def text_change(before: str | None, after: str | None) -> Any:
    """[old, new] for the log, or "changed" when only the hidden part differs."""
    pair = [hide_private(before), hide_private(after)]
    return "changed" if pair[0] == pair[1] else pair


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
