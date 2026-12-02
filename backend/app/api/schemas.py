"""Typed request/response models. Unknown request fields are rejected."""

import uuid
from datetime import datetime
from typing import Annotated, Any
from zoneinfo import available_timezones

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.core.security import normalize_email, normalize_phone
from app.models import Role, UnitKind


def _tz(value: str) -> str:
    if value not in available_timezones():
        raise ValueError("Unknown time zone")
    return value


# PostgreSQL text cannot hold NUL or other control characters usefully; reject them.
_PRINTABLE = r"^[^\x00-\x1f\x7f]+$"
Name = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=120, pattern=_PRINTABLE),
]
ShortName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=80, pattern=_PRINTABLE),
]
Email = Annotated[str, StringConstraints(pattern=_PRINTABLE), AfterValidator(normalize_email)]
Phone = Annotated[str, AfterValidator(normalize_phone)]
Timezone = Annotated[str, AfterValidator(_tz)]
Password = Annotated[str, Field(min_length=1, max_length=256)]


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class LoginIn(In):
    identifier: Annotated[str, Field(min_length=1, max_length=254)]
    password: Password


class OtpRequestIn(In):
    phone: Annotated[str, Field(min_length=1, max_length=32)]


class OtpVerifyIn(OtpRequestIn):
    code: Annotated[str, Field(pattern=r"^[0-9]{6}$")]


class ChangePasswordIn(In):
    current_password: Password
    new_password: Password


class MeOut(BaseModel):
    id: uuid.UUID
    full_name: str
    role: Role
    business_name: str
    capabilities: list[str]
    must_change_password: bool


class CityIn(In):
    name: ShortName
    state: ShortName


class CityOut(Out):
    id: uuid.UUID
    name: str
    state: str


class PropertyIn(In):
    name: Name
    city_id: uuid.UUID
    timezone: Timezone = "Asia/Kolkata"


class PropertyPatch(In):
    name: Name | None = None
    city_id: uuid.UUID | None = None
    timezone: Timezone | None = None
    is_active: bool | None = None


class PropertyOut(Out):
    id: uuid.UUID
    name: str
    city_id: uuid.UUID
    timezone: str
    is_active: bool


class UnitIn(In):
    name: ShortName
    kind: UnitKind


class UnitPatch(In):
    name: ShortName | None = None
    kind: UnitKind | None = None
    is_active: bool | None = None


class UnitOut(Out):
    id: uuid.UUID
    property_id: uuid.UUID
    name: str
    kind: UnitKind
    is_active: bool


class MemberIn(In):
    full_name: Name
    role: Role
    email: Email | None = None
    phone: Phone | None = None
    property_ids: list[uuid.UUID] = Field(default_factory=list, max_length=200)


class MemberPatch(In):
    full_name: Name | None = None
    role: Role | None = None
    email: Email | None = None
    phone: Phone | None = None
    is_active: bool | None = None
    property_ids: list[uuid.UUID] | None = Field(default=None, max_length=200)


class MemberOut(BaseModel):
    id: uuid.UUID
    full_name: str
    role: Role
    email: str | None
    phone: str | None
    is_active: bool
    property_ids: list[uuid.UUID]


class MemberCreatedOut(BaseModel):
    member: MemberOut
    # Shown once; only its hash is stored.
    temporary_password: str


class AuditOut(BaseModel):
    id: int
    action: str
    entity_type: str
    entity_id: uuid.UUID | None
    actor_name: str | None
    details: dict[str, Any]
    created_at: datetime
