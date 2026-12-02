"""Milestone 1 tables.

Tenant rule: every tenant-owned row carries business_id, and references between tenant-owned
rows use composite foreign keys that include business_id. The database itself therefore rejects
a row in one business that points at a row in another, even if application code has a bug.
"""

import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    Index,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Role(StrEnum):
    OWNER = "owner"
    MANAGER = "manager"
    RECEPTION = "reception"
    HOUSEKEEPING = "housekeeping"


class UnitKind(StrEnum):
    ROOM = "room"
    APARTMENT_SUITE = "apartment_suite"


def _id() -> Mapped[uuid.UUID]:
    return mapped_column(primary_key=True, default=uuid.uuid4)


def _now() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now())


def _updated() -> Mapped[datetime]:
    return mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Business(Base):
    __tablename__ = "businesses"
    id: Mapped[uuid.UUID] = _id()
    name: Mapped[str] = mapped_column(String(120))
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    created_at: Mapped[datetime] = _now()


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("business_id", "id", name="uq_users_business_id_id"),
        UniqueConstraint("email", name="uq_users_email"),
        UniqueConstraint("phone", name="uq_users_phone"),
        CheckConstraint(
            "role IN ('owner','manager','reception','housekeeping')", name="role_valid"
        ),
        CheckConstraint("email IS NOT NULL OR phone IS NOT NULL", name="has_login"),
        CheckConstraint(
            "role NOT IN ('owner','manager') OR email IS NOT NULL", name="admin_has_email"
        ),
        CheckConstraint("email = lower(email)", name="email_lowercase"),
    )
    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    role: Mapped[str] = mapped_column(String(20))
    full_name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str | None] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(16))
    password_hash: Mapped[str] = mapped_column(String(255))
    must_change_password: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = _updated()


class City(Base):
    __tablename__ = "cities"
    __table_args__ = (
        UniqueConstraint("business_id", "id", name="uq_cities_business_id_id"),
        Index(
            "uq_cities_name", "business_id", text("lower(name)"), text("lower(state)"), unique=True
        ),
    )
    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    name: Mapped[str] = mapped_column(String(80))
    state: Mapped[str] = mapped_column(String(80))
    created_at: Mapped[datetime] = _now()


class Property(Base):
    __tablename__ = "properties"
    __table_args__ = (
        UniqueConstraint("business_id", "id", name="uq_properties_business_id_id"),
        ForeignKeyConstraint(
            ["business_id", "city_id"],
            ["cities.business_id", "cities.id"],
            name="fk_properties_city_same_business",
        ),
        Index("uq_properties_name", "business_id", text("lower(name)"), unique=True),
    )
    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    city_id: Mapped[uuid.UUID] = mapped_column()
    name: Mapped[str] = mapped_column(String(120))
    # IANA name; hospitality dates are interpreted in this zone.
    timezone: Mapped[str] = mapped_column(String(64), server_default="Asia/Kolkata")
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = _updated()


class PropertyAssignment(Base):
    __tablename__ = "property_assignments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["business_id", "user_id"],
            ["users.business_id", "users.id"],
            name="fk_property_assignments_user_same_business",
        ),
        ForeignKeyConstraint(
            ["business_id", "property_id"],
            ["properties.business_id", "properties.id"],
            name="fk_property_assignments_property_same_business",
        ),
        Index("ix_property_assignments_property", "business_id", "property_id"),
    )
    user_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    property_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    business_id: Mapped[uuid.UUID] = mapped_column()
    created_at: Mapped[datetime] = _now()


class Unit(Base):
    """Atomic inventory: a room or a whole apartment/suite."""

    __tablename__ = "units"
    __table_args__ = (
        UniqueConstraint("business_id", "id", name="uq_units_business_id_id"),
        ForeignKeyConstraint(
            ["business_id", "property_id"],
            ["properties.business_id", "properties.id"],
            name="fk_units_property_same_business",
        ),
        CheckConstraint("kind IN ('room','apartment_suite')", name="kind_valid"),
        Index("uq_units_name", "property_id", text("lower(name)"), unique=True),
    )
    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column()
    property_id: Mapped[uuid.UUID] = mapped_column()
    name: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(20))
    is_active: Mapped[bool] = mapped_column(server_default=text("true"), default=True)
    created_at: Mapped[datetime] = _now()
    updated_at: Mapped[datetime] = _updated()


class AuthSession(Base):
    __tablename__ = "auth_sessions"
    __table_args__ = (
        UniqueConstraint("token_hash", name="uq_auth_sessions_token_hash"),
        ForeignKeyConstraint(
            ["business_id", "user_id"],
            ["users.business_id", "users.id"],
            name="fk_auth_sessions_user_same_business",
        ),
        CheckConstraint("auth_method IN ('password','otp')", name="auth_method_valid"),
        Index("ix_auth_sessions_user_id", "user_id"),
    )
    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column()
    user_id: Mapped[uuid.UUID] = mapped_column()
    # SHA-256 of a 256-bit random token; the token itself is never stored.
    token_hash: Mapped[str] = mapped_column(String(64))
    auth_method: Mapped[str] = mapped_column(String(10))
    created_at: Mapped[datetime] = _now()
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LoginOtp(Base):
    __tablename__ = "login_otps"
    __table_args__ = (
        ForeignKeyConstraint(
            ["business_id", "user_id"],
            ["users.business_id", "users.id"],
            name="fk_login_otps_user_same_business",
        ),
        Index("ix_login_otps_user_id", "user_id"),
    )
    id: Mapped[uuid.UUID] = _id()
    business_id: Mapped[uuid.UUID] = mapped_column()
    user_id: Mapped[uuid.UUID] = mapped_column()
    code_hash: Mapped[str] = mapped_column(String(255))
    attempts: Mapped[int] = mapped_column(server_default=text("0"), default=0)
    created_at: Mapped[datetime] = _now()
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class LoginAttempt(Base):
    """Throttling data, kept before a tenant is known. Identifiers are stored hashed."""

    __tablename__ = "login_attempts"
    __table_args__ = (
        Index("ix_login_attempts_identifier", "identifier_hash", "kind", "created_at"),
        Index("ix_login_attempts_ip", "ip", "kind", "created_at"),
    )
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    kind: Mapped[str] = mapped_column(String(20))
    identifier_hash: Mapped[str] = mapped_column(String(64))
    ip: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = _now()


class AuditLog(Base):
    """Append-only: a database trigger rejects UPDATE, DELETE and TRUNCATE."""

    __tablename__ = "audit_logs"
    __table_args__ = (
        ForeignKeyConstraint(
            ["business_id", "actor_user_id"],
            ["users.business_id", "users.id"],
            name="fk_audit_logs_actor_same_business",
        ),
        Index("ix_audit_logs_business", "business_id", "id"),
    )
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    business_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("businesses.id"))
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column()
    action: Mapped[str] = mapped_column(String(60))
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[uuid.UUID | None] = mapped_column()
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    ip: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = _now()
