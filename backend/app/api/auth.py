"""Sign-in, sign-out and password change."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from app.api.deps import COOKIE, AnyContext, Context, Db, client_ip
from app.api.schemas import ChangePasswordIn, LoginIn, MeOut, OtpRequestIn, OtpVerifyIn
from app.core.config import get_settings
from app.core.permissions import capabilities_for
from app.core.security import (
    dummy_hash,
    hash_secret,
    new_otp,
    new_token,
    normalize_identifier,
    password_problem,
    sha256,
    verify_secret,
)
from app.models import AuthSession, Business, LoginAttempt, LoginOtp, Role, User
from app.services import audit
from app.services.otp import get_otp_sender

router = APIRouter(prefix="/api/auth", tags=["auth"])

WINDOW = timedelta(minutes=15)
MAX_FAILURES_PER_IDENTIFIER = 10
MAX_FAILURES_PER_IP = 100
MAX_OTP_REQUESTS = 3
MAX_OTP_REQUESTS_PER_IP = 30
OTP_TTL = timedelta(minutes=5)
MAX_OTP_ATTEMPTS = 5
OTP_ROLES = (Role.RECEPTION, Role.HOUSEKEEPING)
BAD_LOGIN = "Incorrect sign-in details"


def revoke_sessions(db: Session, user_id: uuid.UUID, *, keep: uuid.UUID | None = None) -> None:
    stmt = update(AuthSession).where(
        AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None)
    )
    if keep is not None:
        stmt = stmt.where(AuthSession.id != keep)
    db.execute(stmt.values(revoked_at=func.now()))


def _throttle(
    db: Session, kind: str, identifier: str, ip: str, per_identifier: int, per_ip: int
) -> None:
    """Serialise attempts per identifier, then count recent ones. Lock ends with the transaction."""
    key = sha256(identifier)
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": kind + key})
    recent = (
        select(func.count())
        .select_from(LoginAttempt)
        .where(LoginAttempt.kind == kind, LoginAttempt.created_at > datetime.now(UTC) - WINDOW)
    )
    by_identifier = db.scalar(recent.where(LoginAttempt.identifier_hash == key)) or 0
    by_ip = db.scalar(recent.where(LoginAttempt.ip == ip)) or 0
    if by_identifier >= per_identifier or by_ip >= per_ip:
        raise HTTPException(429, "Too many attempts. Try again in 15 minutes.")


def _add_attempt(db: Session, kind: str, identifier: str, ip: str) -> None:
    db.add(LoginAttempt(kind=kind, identifier_hash=sha256(identifier), ip=ip))


def _find_user(db: Session, identifier: str) -> User | None:
    """Locks the row, so a simultaneous reset or deactivation cannot be outrun by a sign-in."""
    column = User.email if "@" in identifier else User.phone
    return db.scalar(
        select(User)
        .join(Business, Business.id == User.business_id)
        .where(column == identifier, User.is_active, Business.is_active)
        .with_for_update(of=User)
    )


def _me(ctx: Context) -> MeOut:
    return MeOut(
        id=ctx.user.id,
        full_name=ctx.user.full_name,
        role=Role(ctx.role),
        business_name=ctx.business.name,
        capabilities=sorted(capabilities_for(ctx.role)),
        must_change_password=ctx.password_change_required,
    )


def _start_session(
    db: Session,
    request: Request,
    response: Response,
    user: User,
    method: Literal["password", "otp"],
) -> MeOut:
    settings = get_settings()
    now = datetime.now(UTC)
    old = request.cookies.get(COOKIE)
    if old:
        db.execute(
            update(AuthSession)
            .where(AuthSession.token_hash == sha256(old), AuthSession.revoked_at.is_(None))
            .values(revoked_at=now)
        )
    token = new_token()
    lifetime = timedelta(hours=settings.session_absolute_hours)
    session = AuthSession(
        business_id=user.business_id,
        user_id=user.id,
        token_hash=sha256(token),
        auth_method=method,
        last_seen_at=now,
        expires_at=now + lifetime,
    )
    db.add(session)
    audit.record(
        db,
        business_id=user.business_id,
        actor_user_id=user.id,
        action="auth.login",
        entity_type="user",
        entity_id=user.id,
        ip=client_ip(request),
        details={"method": method},
    )
    db.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=int(lifetime.total_seconds()),
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    business = db.get_one(Business, user.business_id)
    return _me(Context(user, session, business, client_ip(request)))


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Db) -> MeOut:
    identifier, ip = normalize_identifier(body.identifier), client_ip(request)
    _throttle(db, "login", identifier, ip, MAX_FAILURES_PER_IDENTIFIER, MAX_FAILURES_PER_IP)
    user = _find_user(db, identifier)
    ok = verify_secret(user.password_hash if user else dummy_hash(), body.password)
    if user is None or not ok:
        _add_attempt(db, "login", identifier, ip)
        if user is not None:
            audit.record(
                db,
                business_id=user.business_id,
                actor_user_id=None,
                action="auth.login_failed",
                entity_type="user",
                entity_id=user.id,
                ip=ip,
            )
        db.commit()
        raise HTTPException(401, BAD_LOGIN)
    return _start_session(db, request, response, user, "password")


@router.post("/otp/request", status_code=202)
def request_otp(body: OtpRequestIn, request: Request, db: Db) -> dict[str, str]:
    sender = get_otp_sender()
    if sender is None:
        raise HTTPException(503, "Code sign-in is not set up yet. Use your password.")
    phone, ip = normalize_identifier(body.phone), client_ip(request)
    _throttle(db, "otp_request", phone, ip, MAX_OTP_REQUESTS, MAX_OTP_REQUESTS_PER_IP)
    _add_attempt(db, "otp_request", phone, ip)
    user = None if "@" in phone else _find_user(db, phone)
    code = new_otp()
    code_hash = hash_secret(code)
    if user is not None and user.role in OTP_ROLES:
        # A new code replaces any earlier one.
        db.execute(
            update(LoginOtp)
            .where(LoginOtp.user_id == user.id, LoginOtp.consumed_at.is_(None))
            .values(consumed_at=func.now())
        )
        db.add(
            LoginOtp(
                business_id=user.business_id,
                user_id=user.id,
                code_hash=code_hash,
                expires_at=datetime.now(UTC) + OTP_TTL,
            )
        )
        db.commit()
        sender.send(phone, code)
    else:
        db.commit()
    return {"status": "If this phone number can sign in with a code, one has been sent."}


@router.post("/otp/verify")
def verify_otp(body: OtpVerifyIn, request: Request, response: Response, db: Db) -> MeOut:
    phone, ip = normalize_identifier(body.phone), client_ip(request)
    _throttle(db, "otp_verify", phone, ip, MAX_FAILURES_PER_IDENTIFIER, MAX_FAILURES_PER_IP)
    user = None if "@" in phone else _find_user(db, phone)
    otp = None
    if user is not None and user.role in OTP_ROLES:
        otp = db.scalar(
            select(LoginOtp)
            .where(
                LoginOtp.user_id == user.id,
                LoginOtp.consumed_at.is_(None),
                LoginOtp.expires_at > datetime.now(UTC),
                LoginOtp.attempts < MAX_OTP_ATTEMPTS,
            )
            .order_by(LoginOtp.created_at.desc())
            .limit(1)
            .with_for_update()
        )
    ok = verify_secret(otp.code_hash if otp else dummy_hash(), body.code)
    if user is None or otp is None or not ok:
        if otp is not None:
            otp.attempts += 1
        _add_attempt(db, "otp_verify", phone, ip)
        db.commit()
        raise HTTPException(401, BAD_LOGIN)
    otp.consumed_at = datetime.now(UTC)
    return _start_session(db, request, response, user, "otp")


@router.get("/me")
def me(ctx: AnyContext) -> MeOut:
    return _me(ctx)


@router.post("/logout", status_code=204)
def logout(ctx: AnyContext, response: Response, db: Db) -> None:
    ctx.session.revoked_at = datetime.now(UTC)
    audit.record(
        db,
        business_id=ctx.business_id,
        actor_user_id=ctx.user.id,
        action="auth.logout",
        entity_type="user",
        entity_id=ctx.user.id,
        ip=ctx.ip,
    )
    db.commit()
    response.delete_cookie(COOKIE, path="/")


@router.post("/change-password", status_code=204)
def change_password(body: ChangePasswordIn, ctx: AnyContext, db: Db) -> None:
    identifier = f"change:{ctx.user.id}"
    _throttle(db, "login", identifier, ctx.ip, MAX_FAILURES_PER_IDENTIFIER, MAX_FAILURES_PER_IP)
    # Lock and re-read so a simultaneous reset by an owner cannot be overwritten.
    user = db.scalar(
        select(User)
        .where(User.id == ctx.user.id, User.is_active)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if user is None or not verify_secret(user.password_hash, body.current_password):
        _add_attempt(db, "login", identifier, ctx.ip)
        db.commit()
        raise HTTPException(400, "Current password is incorrect.")
    problem = password_problem(
        body.new_password, user.role, name=user.full_name, email=user.email, phone=user.phone
    )
    if problem is None and body.new_password == body.current_password:
        problem = "Choose a password you are not already using."
    if problem:
        raise HTTPException(400, problem)
    user.password_hash = hash_secret(body.new_password)
    user.must_change_password = False
    revoke_sessions(db, user.id, keep=ctx.session.id)
    audit.record(
        db,
        business_id=ctx.business_id,
        actor_user_id=user.id,
        action="auth.password_changed",
        entity_type="user",
        entity_id=user.id,
        ip=ctx.ip,
    )
    db.commit()
