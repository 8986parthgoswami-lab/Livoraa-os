"""Team management and activity log (owner only)."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.api.auth import revoke_sessions
from app.api.deps import Context, Db, require
from app.api.schemas import AuditOut, MemberCreatedOut, MemberIn, MemberOut, MemberPatch
from app.core.permissions import Capability
from app.core.security import hash_secret, new_temporary_password
from app.models import AuditLog, Business, City, Property, PropertyAssignment, Role, Unit, User
from app.services import audit

router = APIRouter(prefix="/api", tags=["team"])

TeamManager = Annotated[Context, Depends(require(Capability.TEAM_MANAGE))]
AuditViewer = Annotated[Context, Depends(require(Capability.AUDIT_VIEW))]


def _log(
    db: Session, ctx: Context, action: str, user_id: uuid.UUID, details: dict[str, Any]
) -> None:
    audit.record(
        db,
        business_id=ctx.business_id,
        actor_user_id=ctx.user.id,
        action=action,
        entity_type="user",
        entity_id=user_id,
        ip=ctx.ip,
        details=details,
    )


def _assigned(db: Session, ctx: Context, user_id: uuid.UUID) -> list[uuid.UUID]:
    return list(
        db.scalars(
            select(PropertyAssignment.property_id)
            .where(
                PropertyAssignment.business_id == ctx.business_id,
                PropertyAssignment.user_id == user_id,
            )
            .order_by(PropertyAssignment.property_id)
        )
    )


def _out(user: User, property_ids: list[uuid.UUID]) -> MemberOut:
    return MemberOut(
        id=user.id,
        full_name=user.full_name,
        role=Role(user.role),
        email=user.email,
        phone=user.phone,
        is_active=user.is_active,
        property_ids=property_ids,
    )


def _set_assignments(
    db: Session, ctx: Context, user_id: uuid.UUID, property_ids: list[uuid.UUID]
) -> None:
    wanted = set(property_ids)
    found = set(
        db.scalars(
            select(Property.id).where(
                Property.business_id == ctx.business_id, Property.id.in_(wanted)
            )
        )
    )
    if found != wanted:
        raise HTTPException(422, "Property not found")
    db.execute(
        delete(PropertyAssignment).where(
            PropertyAssignment.business_id == ctx.business_id,
            PropertyAssignment.user_id == user_id,
        )
    )
    db.add_all(
        PropertyAssignment(business_id=ctx.business_id, user_id=user_id, property_id=pid)
        for pid in wanted
    )


def _lock_team(db: Session, ctx: Context) -> None:
    """Team changes in one business run one at a time.

    The actor is re-read after waiting: they may have been demoted or deactivated meanwhile.
    """
    db.scalar(
        select(Business.id).where(Business.id == ctx.business_id).with_for_update(key_share=True)
    )
    actor = db.scalar(
        select(User).where(User.id == ctx.user.id).execution_options(populate_existing=True)
    )
    if actor is None or not actor.is_active or actor.role != Role.OWNER:
        raise HTTPException(403, "You do not have permission to do this")


def _get_member(db: Session, ctx: Context, user_id: uuid.UUID) -> User:
    _lock_team(db, ctx)
    user = db.scalar(
        select(User)
        .where(User.id == user_id, User.business_id == ctx.business_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if user is None:
        raise HTTPException(404, "Not found")
    return user


def _check_login_fields(role: str, email: str | None, phone: str | None) -> None:
    if role in (Role.OWNER, Role.MANAGER) and not email:
        raise HTTPException(422, "Owners and managers need an email address")
    if not email and not phone:
        raise HTTPException(422, "Enter a phone number or an email address")


@router.get("/team")
def list_team(ctx: TeamManager, db: Db) -> list[MemberOut]:
    by_user: dict[uuid.UUID, list[uuid.UUID]] = {}
    for a in db.scalars(
        select(PropertyAssignment).where(PropertyAssignment.business_id == ctx.business_id)
    ):
        by_user.setdefault(a.user_id, []).append(a.property_id)
    users = db.scalars(
        select(User).where(User.business_id == ctx.business_id).order_by(User.full_name)
    )
    return [_out(u, by_user.get(u.id, [])) for u in users]


@router.post("/team", status_code=201)
def add_member(body: MemberIn, ctx: TeamManager, db: Db) -> MemberCreatedOut:
    _check_login_fields(body.role, body.email, body.phone)
    _lock_team(db, ctx)
    password = new_temporary_password()
    user = User(
        business_id=ctx.business_id,
        role=body.role.value,
        full_name=body.full_name,
        email=body.email,
        phone=body.phone,
        password_hash=hash_secret(password),
        must_change_password=True,
    )
    db.add(user)
    db.flush()
    _set_assignments(db, ctx, user.id, body.property_ids)
    _log(
        db,
        ctx,
        "team.member_added",
        user.id,
        {"role": user.role, "property_ids": sorted(str(p) for p in body.property_ids)},
    )
    db.commit()
    return MemberCreatedOut(
        member=_out(user, _assigned(db, ctx, user.id)), temporary_password=password
    )


@router.patch("/team/{user_id}")
def update_member(user_id: uuid.UUID, body: MemberPatch, ctx: TeamManager, db: Db) -> MemberOut:
    user = _get_member(db, ctx, user_id)
    changes = body.model_dump(exclude_unset=True)
    property_ids: list[uuid.UUID] | None = changes.pop("property_ids", None)
    for required in ("full_name", "role", "is_active"):
        if required in changes and changes[required] is None:
            raise HTTPException(422, f"{required} cannot be empty")
    if "role" in changes:
        changes["role"] = changes["role"].value
    new_role = changes.get("role", user.role)
    deactivating = changes.get("is_active") is False
    if user.id == ctx.user.id and (new_role != user.role or deactivating):
        raise HTTPException(409, "You cannot change your own role or deactivate yourself")
    if user.role == Role.OWNER and (new_role != Role.OWNER or deactivating):
        others = db.scalar(
            select(func.count())
            .select_from(User)
            .where(
                User.business_id == ctx.business_id,
                User.role == Role.OWNER.value,
                User.is_active,
                User.id != user.id,
            )
        )
        if not others:
            raise HTTPException(409, "A business needs at least one active owner")
    _check_login_fields(
        new_role, changes.get("email", user.email), changes.get("phone", user.phone)
    )
    diff: dict[str, Any] = {}
    access_changed = False
    for field, value in changes.items():
        before = getattr(user, field)
        if before != value:
            setattr(user, field, value)
            # Contact details stay out of the log; record only that they changed.
            diff[field] = "changed" if field in ("email", "phone") else [before, value]
            access_changed |= field in ("role", "is_active", "email", "phone")
    db.flush()
    if property_ids is not None:
        before_ids = {str(p) for p in _assigned(db, ctx, user.id)}
        after_ids = {str(p) for p in property_ids}
        if before_ids != after_ids:
            _set_assignments(db, ctx, user.id, property_ids)
            diff["property_ids"] = [sorted(before_ids), sorted(after_ids)]
    if access_changed and user.id != ctx.user.id:
        revoke_sessions(db, user.id)
    if diff:
        _log(db, ctx, "team.member_updated", user.id, diff)
    db.commit()
    return _out(user, _assigned(db, ctx, user.id))


@router.post("/team/{user_id}/reset-password")
def reset_password(user_id: uuid.UUID, ctx: TeamManager, db: Db) -> MemberCreatedOut:
    user = _get_member(db, ctx, user_id)
    if user.id == ctx.user.id:
        raise HTTPException(409, "Use Change password for your own account")
    password = new_temporary_password()
    user.password_hash = hash_secret(password)
    user.must_change_password = True
    revoke_sessions(db, user.id)
    _log(db, ctx, "team.password_reset", user.id, {})
    db.commit()
    return MemberCreatedOut(
        member=_out(user, _assigned(db, ctx, user.id)), temporary_password=password
    )


@router.get("/audit")
def list_audit(
    ctx: AuditViewer,
    db: Db,
    before_id: Annotated[int | None, Query(ge=1, le=2**63 - 1)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> list[AuditOut]:
    stmt = (
        select(AuditLog, User.full_name, User.role)
        .outerjoin(
            User,
            (User.id == AuditLog.actor_user_id) & (User.business_id == AuditLog.business_id),
        )
        .where(AuditLog.business_id == ctx.business_id)
        .order_by(AuditLog.id.desc())
        .limit(limit)
    )
    if before_id is not None:
        stmt = stmt.where(AuditLog.id < before_id)
    rows = list(db.execute(stmt))
    names, unit_property = _names(db, ctx)
    return [_audit_out(log, name, role, names, unit_property) for log, name, role in rows]


def _names(db: Session, ctx: Context) -> tuple[dict[str, str], dict[str, str]]:
    """Current names of this business's records, and each unit's property."""
    names: dict[str, str] = {}
    for stmt in (
        select(City.id, City.name).where(City.business_id == ctx.business_id),
        select(Property.id, Property.name).where(Property.business_id == ctx.business_id),
        select(User.id, User.full_name).where(User.business_id == ctx.business_id),
    ):
        names |= {str(id_): name for id_, name in db.execute(stmt)}
    unit_property: dict[str, str] = {}
    units = select(Unit.id, Unit.name, Unit.property_id).where(Unit.business_id == ctx.business_id)
    for unit_id, name, property_id in db.execute(units):
        names[str(unit_id)] = name
        unit_property[str(unit_id)] = str(property_id)
    return names, unit_property


def _audit_out(
    log: AuditLog,
    actor_name: str | None,
    actor_role: str | None,
    names: dict[str, str],
    unit_property: dict[str, str],
) -> AuditOut:
    """Add readable names: what was changed, and any record mentioned in the details."""
    entity = str(log.entity_id)
    if log.entity_type in ("booking", "block", "import"):
        parts = [names.get(str(log.details.get(k))) for k in ("property_id", "unit_id")]
        parts.append(log.details.get("reference"))
        subject = " · ".join(p for p in parts if p) or None
    elif log.entity_type in ("unit", "photo"):
        unit_id = entity if log.entity_type == "unit" else log.details.get("unit_id")
        property_id = log.details.get("property_id") or unit_property.get(unit_id or "")
        parts = [names.get(property_id or ""), names.get(unit_id or "")]
        subject = " · ".join(p for p in parts if p) or None
    else:
        subject = names.get(entity)
    mentioned: list[Any] = []
    for value in log.details.values():
        for item in value if isinstance(value, list) else [value]:
            mentioned += item if isinstance(item, list) else [item]
    return AuditOut(
        id=log.id,
        action=log.action,
        entity_type=log.entity_type,
        entity_id=log.entity_id,
        actor_name=actor_name,
        actor_role=actor_role,
        subject=subject,
        details=log.details,
        names={m: names[m] for m in mentioned if isinstance(m, str) and m in names},
        created_at=log.created_at,
    )
