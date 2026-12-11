"""Typed request/response models. Unknown request fields are rejected."""

import re
import uuid
from datetime import date, datetime, time
from decimal import Decimal
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit
from zoneinfo import available_timezones

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    StringConstraints,
)

from app.core.security import normalize_email, normalize_phone
from app.models import (
    Alert,
    EntryKind,
    EntryStatus,
    ExpenseCategory,
    PaymentKind,
    PayMode,
    Role,
    Source,
    UnitKind,
    UnitStatus,
)


def _tz(value: str) -> str:
    if value not in available_timezones():
        raise ValueError("Unknown time zone")
    return value


def _https(value: str) -> str:
    try:
        parts = urlsplit(value)
        _ = parts.port  # raises when the port is not a valid number
    except ValueError:
        parts = None
    if (
        parts is None
        or not value.startswith("https://")
        or not parts.hostname
        # "https://maps.google.com@evil.example" shows one site and opens another.
        or "@" in parts.netloc
    ):
        raise ValueError("Enter a full link starting with https://")
    return value


def _amenities(values: list[str]) -> list[str]:
    """Drop repeats (ignoring capitals) and keep the given order."""
    unique: dict[str, str] = {}
    for value in values:
        unique.setdefault(value.lower(), value)
    return list(unique.values())


def _local_time(value: time) -> time:
    if value.tzinfo is not None:
        raise ValueError("Use a local time without a time zone")
    return value.replace(second=0, microsecond=0)


def _visible(value: str) -> str:
    if not any(c.isalnum() for c in value):
        raise ValueError("Use at least one letter or number")
    return value


def _not_bool(value: object) -> object:
    if isinstance(value, bool):
        raise ValueError("Enter a number")
    return value


# Rejects control characters, and invisible or text-reversing ones that make two names look the
# same. Joiners (U+200C, U+200D) stay allowed: Hindi spelling needs them.
_PRINTABLE = r"^[^\x00-\x1f\x7f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]+$"
Name = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=120, pattern=_PRINTABLE),
    AfterValidator(_visible),
]
ShortName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=80, pattern=_PRINTABLE),
    AfterValidator(_visible),
]
LongText = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=4000,
        pattern=r"^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+$",
    ),
]
MapLink = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=1000, pattern=r"^[^\x00-\x20\x7f]+$"),
    AfterValidator(_https),
]
Color = Annotated[str, StringConstraints(to_lower=True, pattern=r"^#[0-9a-fA-F]{6}$")]
LocalTime = Annotated[time, AfterValidator(_local_time)]
Note = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200, pattern=_PRINTABLE)
]
Amenity = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60, pattern=_PRINTABLE)
]
Amenities = Annotated[list[Amenity], Field(max_length=40), AfterValidator(_amenities)]
Capacity = Annotated[int, BeforeValidator(_not_bool), Field(ge=1, le=100)]
Rate = Annotated[Decimal, Field(ge=0, max_digits=12, decimal_places=2)]
TaxRate = Annotated[Decimal, Field(ge=0, le=100, decimal_places=2)]
Email = Annotated[str, StringConstraints(pattern=_PRINTABLE), AfterValidator(normalize_email)]
Phone = Annotated[str, AfterValidator(normalize_phone)]
Timezone = Annotated[str, AfterValidator(_tz)]
Guests = Annotated[int, BeforeValidator(_not_bool), Field(ge=1, le=100)]
Day = Annotated[date, Field(ge=date(2000, 1, 1), le=date(2100, 1, 1))]
Password = Annotated[str, Field(min_length=1, max_length=256)]
# Rupees, more than zero. Sent as text ("2500.50") so no rounding happens on the way.
_CENT = Decimal("0.01")
Amount = Annotated[
    Decimal,
    Field(gt=0, le=10_000_000, max_digits=12, decimal_places=2),
    AfterValidator(lambda v: v.quantize(_CENT)),
]
AmountOrZero = Annotated[
    Decimal,
    Field(ge=0, le=10_000_000, max_digits=12, decimal_places=2),
    AfterValidator(lambda v: v.quantize(_CENT)),
]
Short = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80, pattern=_PRINTABLE)
]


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


def _website(value: str) -> str:
    """A web address as people write it: "www.livoraastays.com" or "https://…/stays"."""
    if not re.fullmatch(
        r"(https?://)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(/\S*)?",
        value,
        re.IGNORECASE,
    ):
        raise ValueError("Enter a web address such as www.example.com")
    return value


Website = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=200), AfterValidator(_website)
]
# Stored without the "@"; Instagram allows letters, digits, "." and "_", up to 30 characters.
Instagram = Annotated[
    str,
    StringConstraints(strip_whitespace=True, pattern=r"^@?[A-Za-z0-9._]{1,30}$"),
    AfterValidator(lambda v: v.removeprefix("@")),
]
Line = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120, pattern=_PRINTABLE)
]


class BusinessOut(Out):
    name: str
    contact_phone: str | None
    contact_email: str | None
    website: str | None
    instagram: str | None
    tagline: str | None
    locations_line: str | None


class BusinessPatch(In):
    """Send null to clear a detail. The business name is not changed here."""

    contact_phone: Phone | None = None
    contact_email: Email | None = None
    website: Website | None = None
    instagram: Instagram | None = None
    tagline: Short | None = None
    locations_line: Line | None = None


class CityIn(In):
    name: ShortName
    state: ShortName


class CityPatch(In):
    name: ShortName | None = None
    state: ShortName | None = None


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
    address: LongText | None = None
    map_link: MapLink | None = None
    caretaker_name: Name | None = None
    caretaker_phone: Phone | None = None
    checkin_time: LocalTime | None = None
    checkout_time: LocalTime | None = None
    checkin_instructions: LongText | None = None
    house_rules: LongText | None = None
    accent_color: Color | None = None


class PropertyOut(Out):
    id: uuid.UUID
    name: str
    city_id: uuid.UUID
    timezone: str
    is_active: bool
    address: str | None
    map_link: str | None
    caretaker_name: str | None
    caretaker_phone: str | None
    checkin_time: time | None
    checkout_time: time | None
    checkin_instructions: str | None
    house_rules: str | None
    accent_color: str | None


class UnitIn(In):
    name: ShortName
    kind: UnitKind
    capacity: Capacity | None = None
    base_rate: Rate | None = None
    tax_rate: TaxRate | None = None
    amenities: Amenities = Field(default_factory=list)


class UnitPatch(In):
    name: ShortName | None = None
    kind: UnitKind | None = None
    is_active: bool | None = None
    capacity: Capacity | None = None
    base_rate: Rate | None = None
    tax_rate: TaxRate | None = None
    amenities: Amenities | None = None


class UnitStatusIn(In):
    status: UnitStatus
    note: Note | None = None


class UnitOut(Out):
    id: uuid.UUID
    property_id: uuid.UUID
    name: str
    kind: UnitKind
    is_active: bool
    capacity: int | None
    base_rate: Decimal | None
    tax_rate: Decimal | None
    amenities: list[str]
    status: UnitStatus
    status_note: str | None
    status_changed_at: datetime


class QrOut(BaseModel):
    url: str
    svg: str
    # False while the address is this computer: a printed code would not work for guests.
    ready_to_print: bool


class PhotoOut(Out):
    id: uuid.UUID
    unit_id: uuid.UUID | None
    purpose: Literal["photo", "logo"]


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
    actor_role: str | None
    subject: str | None
    details: dict[str, Any]
    names: dict[str, str]
    created_at: datetime


class BookingIn(In):
    property_id: uuid.UUID
    unit_id: uuid.UUID
    start_date: Day
    end_date: Day
    guest_name: Name
    guest_phone: Phone | None = None
    guests_count: Guests
    source: Source
    total_amount: Rate | None = None
    notes: LongText | None = None
    # Turns an event from an outside calendar into a booking, keeping its dates.
    import_id: uuid.UUID | None = None


class BookingPatch(In):
    property_id: uuid.UUID | None = None
    unit_id: uuid.UUID | None = None
    start_date: Day | None = None
    end_date: Day | None = None
    guest_name: Name | None = None
    guest_phone: Phone | None = None
    guests_count: Guests | None = None
    source: Source | None = None
    total_amount: Rate | None = None
    notes: LongText | None = None


class ReasonIn(In):
    reason: Note | None = None


class BlockIn(In):
    property_id: uuid.UUID
    unit_id: uuid.UUID
    start_date: Day
    end_date: Day
    reason: Note


class BlockPatch(In):
    start_date: Day | None = None
    end_date: Day | None = None
    reason: Note | None = None


class EntryOut(Out):
    id: uuid.UUID
    property_id: uuid.UUID
    unit_id: uuid.UUID
    kind: EntryKind
    status: EntryStatus
    start_date: date
    end_date: date
    reference: str | None = None
    guest_name: str | None
    guest_phone: str | None
    guests_count: int | None
    source: Source | None
    total_amount: Decimal | None
    notes: str | None
    reason: str | None
    overlapping: bool
    alert: Alert | None
    alert_dismissed: bool
    # Bookings only, filled where a screen needs them (see app.services.money).
    received: Decimal | None = None
    balance: Decimal | None = None
    # When the entry was saved (UTC), apart from the stay dates. Shows a stay entered late.
    created_at: datetime


class CalendarOut(BaseModel):
    start: date
    end: date
    entries: list[EntryOut]


class BookingsPage(BaseModel):
    bookings: list[EntryOut]
    more: bool


class SummaryOut(BaseModel):
    arrivals: list[EntryOut]
    departures: list[EntryOut]
    open_bookings: int


class AvailableUnitOut(Out):
    id: uuid.UUID
    name: str
    kind: UnitKind
    capacity: int | None
    base_rate: Decimal | None


class HistoryOut(BaseModel):
    id: int
    action: str
    actor_name: str | None
    details: dict[str, Any]
    created_at: datetime


class AlertOut(BaseModel):
    entry: EntryOut
    clashes: list[EntryOut]
    external_start: date | None
    external_end: date | None


class FeedIn(In):
    source: Source
    url: MapLink


class FeedOut(BaseModel):
    id: uuid.UUID
    source: Source
    # The link itself holds a secret key, so only its website is shown.
    host: str
    last_attempt_at: datetime | None
    last_success_at: datetime | None
    last_error: str | None


class IcalOut(BaseModel):
    export_url: str
    # False while the address is this computer: other platforms cannot read it.
    reachable: bool
    sync_minutes: int
    feeds: list[FeedOut]


# --- Money (Milestone 4B) ----------------------------------------------------------------------


class PaymentIn(In):
    kind: PaymentKind = PaymentKind.GUEST
    amount: Amount
    # Channel payouts only: commission the channel kept back.
    deducted: AmountOrZero = Decimal(0)
    mode: PayMode
    party: Short | None = None
    # The property's own date. Default: today there.
    paid_on: Day | None = None
    reference: Short | None = None
    note: Note | None = None
    # Made once per form by the app. Sending the same key again never adds a second entry.
    client_key: uuid.UUID
    # Record it even though one just like it exists (same booking, kind, amount and day).
    allow_duplicate: bool = False


class ExpenseIn(In):
    property_id: uuid.UUID
    category: ExpenseCategory
    amount: Amount
    mode: PayMode
    spent_on: Day | None = None
    note: Note | None = None
    client_key: uuid.UUID
    allow_duplicate: bool = False


class VoidIn(In):
    reason: Note


class PaymentOut(BaseModel):
    id: uuid.UUID
    booking_id: uuid.UUID
    booking_reference: str | None
    guest_name: str | None
    property_id: uuid.UUID
    kind: PaymentKind
    amount: Decimal
    # Hidden (None) from people who may not see commissions.
    deducted: Decimal | None
    mode: PayMode
    party: str | None
    paid_on: date
    reference: str | None
    note: str | None
    recorded_by_name: str | None
    created_at: datetime
    voided_at: datetime | None
    voided_by_name: str | None
    void_reason: str | None


class BookingMoneyOut(BaseModel):
    total: Decimal | None
    received: Decimal
    balance: Decimal | None
    # None for people who may not see commissions.
    commission: Decimal | None
    net: Decimal | None
    payments: list[PaymentOut]


class PaymentsPage(BaseModel):
    payments: list[PaymentOut]
    gross: Decimal
    commission: Decimal
    net: Decimal
    more: bool


class ExpenseOut(BaseModel):
    id: uuid.UUID
    property_id: uuid.UUID
    category: ExpenseCategory
    amount: Decimal
    mode: PayMode
    spent_on: date
    note: str | None
    created_by_name: str | None
    created_at: datetime
    voided_at: datetime | None
    voided_by_name: str | None
    void_reason: str | None


class ExpensesPage(BaseModel):
    expenses: list[ExpenseOut]
    total: Decimal
    more: bool


class PropertyMoneyOut(BaseModel):
    property_id: uuid.UUID
    day: date
    # Money that actually came in today (guest + channel payouts).
    money_in: Decimal
    spent: Decimal
    # Balances still owed on live bookings, and how many bookings.
    due: Decimal
    due_count: int


class MoneyTodayOut(BaseModel):
    properties: list[PropertyMoneyOut]
    money_in: Decimal
    spent: Decimal
    due: Decimal
    due_count: int
