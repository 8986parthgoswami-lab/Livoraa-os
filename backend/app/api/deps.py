"""Request dependencies: CSRF check, session lookup, capability checks."""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.permissions import Capability, capabilities_for
from app.core.security import sha256
from app.db.session import get_db
from app.models import AuthSession, Business, User

COOKIE = "livoraa_session"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

Db = Annotated[Session, Depends(get_db)]


@dataclass(frozen=True)
class Context:
    user: User
    session: AuthSession
    business: Business
    ip: str

    @property
    def business_id(self) -> uuid.UUID:
        return self.user.business_id

    @property
    def role(self) -> str:
        return self.user.role

    @property
    def password_change_required(self) -> bool:
        return self.user.must_change_password and self.session.auth_method == "password"


def client_ip(request: Request) -> str:
    # Direct peer address. Behind a reverse proxy, configure uvicorn --forwarded-allow-ips.
    return request.client.host if request.client else "unknown"


def require_csrf_header(request: Request) -> None:
    """Browsers cannot send this header cross-site without passing the CORS allow-list."""
    if request.method not in SAFE_METHODS and request.headers.get("x-livoraa-request") != "1":
        raise HTTPException(403, "Missing request header")


def get_context_any(request: Request, db: Db) -> Context:
    """Valid session; password change may still be pending."""
    token = request.cookies.get(COOKIE)
    now = datetime.now(UTC)
    if token:
        idle_limit = now - timedelta(hours=get_settings().session_idle_hours)
        row = db.execute(
            select(AuthSession, User, Business)
            .join(User, User.id == AuthSession.user_id)
            .join(Business, Business.id == User.business_id)
            .where(
                AuthSession.token_hash == sha256(token),
                AuthSession.revoked_at.is_(None),
                AuthSession.expires_at > now,
                AuthSession.last_seen_at > idle_limit,
                User.is_active,
                Business.is_active,
            )
        ).one_or_none()
        if row is not None:
            session, user, business = row
            if session.last_seen_at < now - timedelta(minutes=5):
                session.last_seen_at = now
                db.commit()
            return Context(user, session, business, client_ip(request))
    raise HTTPException(401, "Please sign in")


AnyContext = Annotated[Context, Depends(get_context_any)]


def get_context(ctx: AnyContext) -> Context:
    if ctx.password_change_required:
        raise HTTPException(403, "password_change_required")
    return ctx


def require(capability: Capability) -> Callable[[Context], Context]:
    def check(ctx: Annotated[Context, Depends(get_context)]) -> Context:
        if capability not in capabilities_for(ctx.role):
            raise HTTPException(403, "You do not have permission to do this")
        return ctx

    return check
