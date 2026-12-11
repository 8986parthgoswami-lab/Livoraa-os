"""Security regression tests: every role on every route, logs, headers and hostile input."""

import io
import json
import uuid
from datetime import date, timedelta
from itertools import count
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.core.middleware import MAX_JSON_BYTES
from app.db.session import get_engine
from app.models import AuditLog, CalendarEntry, Expense, IcalFeed, Payment, Photo, Unit, User
from app.services import audit, ical
from tests.integration.conftest import SignIn, Tenant, unique

pytestmark = pytest.mark.integration

OW, M, R, H = "owner", "manager", "reception", "housekeeping"
P = "/api/properties/{property_id}"
U = P + "/units/{unit_id}"
# Who may use each route. A new route fails test_every_route_is_listed until it is added here.
ACCESS: dict[tuple[str, str], set[str]] = {
    ("GET", "/api/cities"): {OW, M, R},
    ("POST", "/api/cities"): {OW},
    ("PATCH", "/api/cities/{city_id}"): {OW},
    ("GET", "/api/properties"): {OW, M, R},
    ("POST", "/api/properties"): {OW},
    ("GET", P): {OW, M, R},
    ("PATCH", P): {OW, M},
    ("GET", P + "/units"): {OW, M, R},
    ("POST", P + "/units"): {OW},
    ("PATCH", U): {OW, M},
    ("PUT", U + "/status"): {OW, M},
    ("GET", U + "/qr"): {OW, M},
    ("POST", U + "/qr/replace"): {OW},
    ("GET", P + "/photos"): {OW, M, R},
    ("POST", P + "/photos"): {OW, M},
    ("GET", P + "/photos/{photo_id}"): {OW, M, R},
    ("DELETE", P + "/photos/{photo_id}"): {OW, M},
    ("GET", "/api/team"): {OW},
    ("POST", "/api/team"): {OW},
    ("PATCH", "/api/team/{user_id}"): {OW},
    ("POST", "/api/team/{user_id}/reset-password"): {OW},
    ("GET", "/api/audit"): {OW},
    ("GET", "/api/calendar"): {OW, M, R},
    ("GET", "/api/availability"): {OW, M, R},
    ("GET", "/api/bookings"): {OW, M, R},
    ("GET", "/api/bookings/summary"): {OW, M, R},
    ("POST", "/api/bookings"): {OW, M, R},
    ("GET", "/api/bookings/{entry_id}"): {OW, M, R},
    ("GET", "/api/bookings/{entry_id}/history"): {OW, M, R},
    ("PATCH", "/api/bookings/{entry_id}"): {OW, M, R},
    ("POST", "/api/bookings/{entry_id}/cancel"): {OW, M},
    ("POST", "/api/bookings/{entry_id}/no-show"): {OW, M},
    ("POST", "/api/blocks"): {OW, M},
    ("PATCH", "/api/blocks/{entry_id}"): {OW, M},
    ("POST", "/api/blocks/{entry_id}/remove"): {OW, M},
    ("GET", "/api/conflicts"): {OW, M, R},
    ("POST", "/api/conflicts/{entry_id}/dismiss"): {OW, M},
    ("GET", U + "/ical"): {OW},
    ("POST", U + "/ical/replace"): {OW},
    ("POST", U + "/ical/feeds"): {OW},
    ("POST", "/api/ical/feeds/{feed_id}/sync"): {OW},
    ("POST", "/api/ical/feeds/{feed_id}/remove"): {OW},
    # Milestone 4B. PRD section 4: reception records payments; expenses and money are owner and
    # manager only.
    ("GET", "/api/bookings/{entry_id}/money"): {OW, M, R},
    ("POST", "/api/bookings/{entry_id}/payments"): {OW, M, R},
    ("POST", "/api/payments/{payment_id}/void"): {OW, M},
    ("GET", "/api/payments"): {OW, M},
    ("POST", "/api/expenses"): {OW, M},
    ("GET", "/api/expenses"): {OW, M},
    ("POST", "/api/expenses/{expense_id}/void"): {OW, M},
    ("GET", "/api/money/today"): {OW, M},
    # Booking vouchers: whoever may open the booking (reception sees its amounts already).
    # Business brand and contact details: owner only.
    ("GET", "/api/bookings/{entry_id}/voucher.pdf"): {OW, M, R},
    ("GET", "/api/business"): {OW},
    ("PATCH", "/api/business"): {OW},
}
OPEN = ("/api/health", "/api/auth/")


DAYS = (date.today() + timedelta(days=n) for n in range(200, 10**6, 2))


def _entry(t: Tenant, n: int, path: str) -> uuid.UUID:
    """A fresh booking, block or flagged event, made directly in the database."""
    prop, unit = (t.p1, t.unit1) if n == 1 else (t.p2, t.unit2)
    start = next(DAYS)
    if path.endswith("/no-show"):
        start = date.today() - timedelta(days=(start - date.today()).days)
    entry = CalendarEntry(
        id=uuid.uuid4(),
        business_id=t.business.id,
        property_id=prop.id,
        unit_id=unit.id,
        start_date=start,
        end_date=start + timedelta(days=1),
    )
    if "/blocks/" in path:
        entry.kind, entry.reason = "block", "Test"
    else:
        entry.kind, entry.source, entry.guest_name = "booking", "direct", "Test Guest"
        entry.guests_count, entry.number = 1, next(NUMBERS)
        entry.alert = "dates_changed" if "/conflicts/" in path else None
    with Session(get_engine(), expire_on_commit=False) as db:
        db.add(entry)
        db.commit()
    return entry.id


NUMBERS = count(500_000)
AMOUNTS = count(11)


def _payment(t: Tenant, n: int) -> uuid.UUID:
    booking = _entry(t, n, "/payment")
    with Session(get_engine(), expire_on_commit=False) as db:
        entry = db.get_one(CalendarEntry, booking)
        payment = Payment(
            id=uuid.uuid4(),
            business_id=t.business.id,
            property_id=entry.property_id,
            booking_id=booking,
            kind="guest",
            amount=100,
            mode="cash",
            paid_on=date.today(),
            client_key=uuid.uuid4(),
            recorded_by=t.owner.id,
        )
        db.add(payment)
        db.commit()
    return payment.id


def _expense(t: Tenant, n: int) -> uuid.UUID:
    prop = t.p1 if n == 1 else t.p2
    expense = Expense(
        id=uuid.uuid4(),
        business_id=t.business.id,
        property_id=prop.id,
        category="other",
        amount=50,
        mode="cash",
        spent_on=date.today(),
        client_key=uuid.uuid4(),
        created_by=t.owner.id,
    )
    with Session(get_engine(), expire_on_commit=False) as db:
        db.add(expense)
        db.commit()
    return expense.id


def _feed(t: Tenant, n: int) -> uuid.UUID:
    prop, unit = (t.p1, t.unit1) if n == 1 else (t.p2, t.unit2)
    feed = IcalFeed(
        id=uuid.uuid4(),
        business_id=t.business.id,
        property_id=prop.id,
        unit_id=unit.id,
        source="airbnb",
        url=f"https://calendar.example.test/{uuid.uuid4()}",
    )
    with Session(get_engine(), expire_on_commit=False) as db:
        db.add(feed)
        db.commit()
    return feed.id


@pytest.fixture(autouse=True)
def no_outside_calendars(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ical, "fetch", lambda _: "BEGIN:VCALENDAR\nEND:VCALENDAR\n")


@pytest.fixture(autouse=True)
def uploads(tmp_path: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))


def jpeg() -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (20, 20), "olive").save(out, "JPEG")
    return out.getvalue()


def _photo(t: Tenant, client: TestClient, n: int = 1) -> str:
    prop, unit = (t.p1, t.unit1) if n == 1 else (t.p2, t.unit2)
    res = client.post(
        f"/api/properties/{prop.id}/photos", params={"unit_id": str(unit.id)}, content=jpeg()
    )
    assert res.status_code == 201, res.text
    return str(res.json()["id"])


def _call(
    c: TestClient, method: str, path: str, t: Tenant, photo: str, *, n: int = 1
) -> tuple[int, str]:
    """A valid request for the route, aimed at tenant t's property n."""
    prop, unit = (t.p1, t.unit1) if n == 1 else (t.p2, t.unit2)
    url = path.format(
        property_id=prop.id,
        unit_id=unit.id,
        photo_id=photo,
        city_id=t.city.id,
        user_id=t.housekeeping.id,
        entry_id=_entry(t, n, path) if "{entry_id}" in path else "",
        feed_id=_feed(t, n) if "{feed_id}" in path else "",
        payment_id=_payment(t, n) if "{payment_id}" in path else "",
        expense_id=_expense(t, n) if "{expense_id}" in path else "",
    )
    start = next(DAYS)
    span = {"start": start.isoformat(), "end": (start + timedelta(days=1)).isoformat()}
    dates = {
        "property_id": str(prop.id),
        "unit_id": str(unit.id),
        "start_date": span["start"],
        "end_date": span["end"],
    }
    queries = {
        "/api/calendar": {"start": span["start"], "property_id": str(prop.id)},
        "/api/availability": span | {"property_id": str(prop.id)},
        "/api/bookings": {"property_id": str(prop.id)},
        "/api/payments": span | {"property_id": str(prop.id)},
        "/api/expenses": span | {"property_id": str(prop.id)},
    }
    bodies: dict[tuple[str, str], Any] = {
        ("POST", "/api/cities"): {"name": unique("C"), "state": "S"},
        ("PATCH", "/api/cities/{city_id}"): {"state": unique("S")},
        ("POST", "/api/properties"): {"name": unique("P"), "city_id": str(t.city.id)},
        ("PATCH", P): {"address": unique("Road")},
        ("POST", P + "/units"): {"name": unique("U"), "kind": "room"},
        ("PATCH", U): {"capacity": 4},
        ("PUT", U + "/status"): {"status": "cleaning"},
        ("POST", "/api/team"): {
            "full_name": "N",
            "role": "reception",
            "email": f"{unique('n')}@example.test",
        },
        ("PATCH", "/api/team/{user_id}"): {"full_name": "N"},
        ("POST", "/api/bookings"): dates
        | {"guest_name": "N", "guests_count": 1, "source": "direct"},
        ("PATCH", "/api/bookings/{entry_id}"): {"guest_name": "N"},
        ("POST", "/api/bookings/{entry_id}/cancel"): {},
        ("POST", "/api/blocks"): dates | {"reason": "N"},
        ("PATCH", "/api/blocks/{entry_id}"): {"reason": "N"},
        ("POST", U + "/ical/feeds"): {
            "source": "airbnb",
            "url": f"https://calendar.example.test/{uuid.uuid4()}",
        },
        ("POST", "/api/bookings/{entry_id}/payments"): {
            "amount": str(next(AMOUNTS)),
            "mode": "cash",
            "client_key": str(uuid.uuid4()),
        },
        ("POST", "/api/payments/{payment_id}/void"): {"reason": "Test"},
        ("POST", "/api/expenses"): {
            "property_id": str(prop.id),
            "category": "other",
            "amount": str(next(AMOUNTS)),
            "mode": "cash",
            "client_key": str(uuid.uuid4()),
        },
        ("POST", "/api/expenses/{expense_id}/void"): {"reason": "Test"},
        ("PATCH", "/api/business"): {"tagline": unique("Tag")},
    }
    body = bodies.get((method, path))
    if (method, path) == ("POST", P + "/photos"):
        res = c.post(url, content=jpeg())
    else:
        params = queries.get(path) if method == "GET" else None
        res = c.request(method, url, json=body, params=params)
    return res.status_code, res.text


def test_every_route_is_listed(app: FastAPI) -> None:
    real = {
        (method.upper(), path)
        for path, methods in app.openapi()["paths"].items()
        for method in methods
        if not path.startswith(OPEN)
    }
    assert real == set(ACCESS)


@pytest.mark.parametrize("role", [OW, M, R, H])
def test_every_role_on_every_route(role: str, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.user(role))
    photo = _photo(a, sign_in(a.owner))
    for (method, path), allowed in ACCESS.items():
        status, body = _call(c, method, path, a, photo)
        if role in allowed:
            assert status in (200, 201, 204), (role, method, path, status, body)
        else:
            assert status == 403, (role, method, path, status, body)


# Routes that name a property in the path, the query or the request.
NAMED_IN_REQUEST = {
    "/api/calendar",
    "/api/availability",
    "/api/bookings",
    "/api/blocks",
    "/api/payments",
    "/api/expenses",
}
SCOPED = [
    k
    for k in ACCESS
    if any(
        x in k[1]
        for x in ("{property_id}", "{entry_id}", "{feed_id}", "{payment_id}", "{expense_id}")
    )
    or k[1] in NAMED_IN_REQUEST
]


@pytest.mark.parametrize("role", [OW, M, R, H])
def test_another_business_is_unreachable_on_every_route(
    role: str, a: Tenant, b: Tenant, sign_in: SignIn, db: Session
) -> None:
    other_photo = _photo(b, sign_in(b.owner))
    c = sign_in(a.user(role))
    token = b.unit1.qr_token
    targets = [k for k in ACCESS if "{" in k[1] or k[1] in NAMED_IN_REQUEST]
    for method, path in targets:
        status, body = _call(c, method, path, b, other_photo)
        assert status == (404 if role in ACCESS[(method, path)] else 403), (method, path, status)
        assert token not in body and b.p1.name not in body
    db.expire_all()
    unit = db.get_one(Unit, b.unit1.id)
    assert (unit.qr_token, unit.status, unit.capacity) == (token, "vacant_ready", None)
    assert db.get(Photo, uuid.UUID(other_photo)) is not None


@pytest.mark.parametrize("role", [M, R, H])
def test_unassigned_property_is_unreachable_on_every_route(
    role: str, a: Tenant, sign_in: SignIn
) -> None:
    photo = _photo(a, sign_in(a.owner), n=2)
    c = sign_in(a.user(role))
    for method, path in SCOPED:
        status, _ = _call(c, method, path, a, photo, n=2)
        assert status == (404 if role in ACCESS[(method, path)] else 403), (method, path, status)


# --- Activity log ---------------------------------------------------------------------------


def test_activity_log_cannot_be_changed(a: Tenant, sign_in: SignIn, db: Session) -> None:
    owner = sign_in(a.owner)
    entry = owner.get("/api/audit").json()[0]["id"]
    for method in ("POST", "PUT", "PATCH", "DELETE"):
        assert owner.request(method, "/api/audit", json={}).status_code == 405
        assert owner.request(method, f"/api/audit/{entry}", json={}).status_code == 404
    for sql in (
        "UPDATE audit_logs SET action = 'x'",
        "DELETE FROM audit_logs",
        "TRUNCATE audit_logs",
    ):
        with pytest.raises(DBAPIError, match="append-only"):
            db.execute(text(sql))
        db.rollback()
    row = db.scalars(select(AuditLog).where(AuditLog.id == entry)).one()
    row.action = "changed"
    with pytest.raises(DBAPIError, match="append-only"):
        db.commit()
    db.rollback()


def test_failed_save_leaves_no_log_entry(a: Tenant, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    before = len(owner.get("/api/audit").json())
    body = {"name": a.unit1.name, "kind": "room"}
    assert owner.post(f"/api/properties/{a.p1.id}/units", json=body).status_code == 409
    assert len(owner.get("/api/audit").json()) == before


def test_no_secret_reaches_the_log(a: Tenant, sign_in: SignIn, db: Session) -> None:
    owner, manager = sign_in(a.owner), sign_in(a.manager)
    email, new_password = f"{unique('secret')}@example.test", "copper-Window-47-rain"
    added = owner.post(
        "/api/team", json={"full_name": "New", "role": "reception", "email": email}
    ).json()
    url = f"/api/team/{added['member']['id']}"
    reset = owner.post(f"{url}/reset-password").json()
    owner.patch(url, json={"phone": "9876512345"})
    owner.post("/api/auth/login", json={"identifier": a.manager.email, "password": "wrong-Guess-1"})
    owner = sign_in(a.owner)
    manager.patch(
        f"/api/properties/{a.p1.id}",
        json={"caretaker_phone": "9876554321", "checkin_instructions": "Door code ZQ-44-71"},
    )
    owner.post(f"/api/properties/{a.p1.id}/units/{a.unit1.id}/qr/replace")
    body = {"current_password": "violet-Tractor-91-lamp", "new_password": new_password}
    assert manager.post("/api/auth/change-password", json=body).status_code == 204
    db.expire_all()
    user = db.get_one(User, uuid.UUID(added["member"]["id"]))
    rows = db.scalars(select(AuditLog).where(AuditLog.business_id == a.business.id)).all()
    logged = json.dumps([[r.action, r.details] for r in rows])
    for secret in (
        added["temporary_password"],
        reset["temporary_password"],
        new_password,
        "wrong-Guess-1",
        "violet-Tractor-91-lamp",
        email,
        "9876512345",
        "9876554321",
        "ZQ-44-71",
        user.password_hash,
        a.unit1.qr_token,
        db.get_one(Unit, a.unit1.id).qr_token,
        owner.cookies["livoraa_session"],
    ):
        assert secret not in logged


def test_secret_fields_are_hidden_even_by_mistake(a: Tenant, db: Session) -> None:
    details = {"new_password": "p", "qr_token": "t", "id_document": "d", "name": "kept"}
    audit.record(
        db,
        business_id=a.business.id,
        actor_user_id=None,
        action="test.entry",
        entity_type="test",
        entity_id=None,
        details=details,
    )
    db.flush()
    row = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(1)).one()
    assert row.details == {
        "new_password": "hidden",
        "qr_token": "hidden",
        "id_document": "hidden",
        "name": "kept",
    }


def test_database_errors_do_not_show_values(db: Session) -> None:
    with pytest.raises(DBAPIError) as caught:
        db.execute(text("SELECT CAST(:v AS integer), CAST(:p AS text)"), {"v": "x", "p": "hidden1"})
    assert "hidden1" not in str(caught.value)


def test_replacing_a_logo_is_logged(a: Tenant, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    for _ in "12":
        owner.post(f"/api/properties/{a.p1.id}/photos", params={"purpose": "logo"}, content=jpeg())
    rows = [r for r in owner.get("/api/audit").json() if r["action"] == "photo.added"]
    assert [r["details"]["replaced"] for r in rows] == [True, False]


# --- Headers and hostile input --------------------------------------------------------------


def test_security_headers(a: Tenant, anon: TestClient, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    responses = [anon.get("/api/health"), anon.get("/api/team"), owner.get("/api/team")]
    for res in responses:
        assert res.headers["x-content-type-options"] == "nosniff"
        assert res.headers["x-frame-options"] == "DENY"
        assert res.headers["cache-control"] == "no-store"
        assert "strict-transport-security" not in res.headers  # local http only
    photo = owner.get(f"/api/properties/{a.p1.id}/photos/{_photo(a, owner)}")
    assert photo.headers["cache-control"] == "private, max-age=300"
    assert photo.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize("env", ["staging", "production"])
def test_deployed_settings(env: str, db: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.config import get_settings
    from app.main import create_app

    monkeypatch.setenv("APP_ENV", env)
    get_settings.cache_clear()
    with TestClient(create_app()) as c:
        assert c.get("/api/docs").status_code == c.get("/api/openapi.json").status_code == 404
        assert "strict-transport-security" in c.get("/api/health").headers


def test_huge_request_is_refused_before_sign_in(anon: TestClient) -> None:
    body = {"identifier": "x", "password": "y" * MAX_JSON_BYTES}
    assert anon.post("/api/auth/login", json=body).status_code == 413

    def chunks() -> Any:  # no Content-Length
        for _ in range(8):
            yield b" " * 65536

    res = anon.post("/api/auth/login", content=chunks())
    assert res.status_code == 413


@pytest.mark.parametrize(
    "body",
    [
        {"name": "\u200b"},
        {"name": "10\u202e1"},
        {"name": "---"},
        {"name": "101\ufeff"},
        {"capacity": True},
        {"capacity": 2.5},
        {"base_rate": "NaN"},
        {"base_rate": "Infinity"},
        {"base_rate": True},
        {"base_rate": "1.005"},
    ],
)
def test_hostile_unit_values_rejected(body: dict[str, Any], a: Tenant, sign_in: SignIn) -> None:
    res = sign_in(a.owner).patch(f"/api/properties/{a.p1.id}/units/{a.unit1.id}", json=body)
    assert res.status_code == 422, res.text


def test_hindi_names_allowed(a: Tenant, sign_in: SignIn) -> None:
    url = f"/api/properties/{a.p1.id}/units/{a.unit1.id}"
    for name in ("कमरा १०१", "क्\u200dष कक्ष"):
        assert sign_in(a.owner).patch(url, json={"name": name}).json()["name"] == name


@pytest.mark.parametrize(
    "link", ["https://maps.example.test@evil.test/", "https://x.test:99999999/"]
)
def test_deceptive_map_links_rejected(link: str, a: Tenant, sign_in: SignIn) -> None:
    res = sign_in(a.owner).patch(f"/api/properties/{a.p1.id}", json={"map_link": link})
    assert res.status_code == 422


def test_qr_over_plain_http_is_not_ready_to_print(
    a: Tenant, sign_in: SignIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.config import get_settings

    monkeypatch.setenv("PUBLIC_APP_URL", "http://app.example.test/")
    get_settings.cache_clear()
    qr = sign_in(a.owner).get(f"/api/properties/{a.p1.id}/units/{a.unit1.id}/qr").json()
    assert qr["ready_to_print"] is False


# --- Inactive units -------------------------------------------------------------------------


@pytest.mark.parametrize("role", [OW, M, R, H])
def test_inactive_units_are_for_owners_and_managers(role: str, a: Tenant, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    photo = _photo(a, owner)
    prop = f"/api/properties/{a.p1.id}"
    unit = f"{prop}/units/{a.unit1.id}"
    c = sign_in(a.user(role))
    for active in (True, False, True):
        assert owner.patch(unit, json={"is_active": active}).status_code == 200
        units, photos = c.get(f"{prop}/units"), c.get(f"{prop}/photos")
        image = c.get(f"{prop}/photos/{photo}")
        if role == H:
            assert {units.status_code, photos.status_code, image.status_code} == {403}
            continue
        shown = active or role in (OW, M)
        assert (str(a.unit1.id) in units.text) is shown
        assert (photo in photos.text) is shown
        assert image.status_code == (200 if shown else 404)
        if not active and role in (OW, M):
            assert c.patch(unit, json={"capacity": 5}).status_code == 200
            assert c.put(f"{unit}/status", json={"status": "cleaning"}).status_code == 200
            assert c.get(f"{unit}/qr").status_code == 200
    if role == M:
        assert c.patch(unit, json={"is_active": False}).status_code == 403


def test_property_photos_stay_visible_to_staff(a: Tenant, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    url = f"/api/properties/{a.p1.id}"
    photo = owner.post(f"{url}/photos", content=jpeg()).json()["id"]
    owner.patch(f"{url}/units/{a.unit1.id}", json={"is_active": False})
    assert sign_in(a.reception).get(f"{url}/photos/{photo}").status_code == 200


# --- Free text in the log -------------------------------------------------------------------


def _last(owner: TestClient, action: str) -> dict[str, Any]:
    rows = [r for r in owner.get("/api/audit").json() if r["action"] == action]
    found: dict[str, Any] = rows[0]
    return found


def test_house_rules_and_notes_are_logged_with_who_and_when(a: Tenant, sign_in: SignIn) -> None:
    owner, manager = sign_in(a.owner), sign_in(a.manager)
    prop = f"/api/properties/{a.p1.id}"
    status = f"{prop}/units/{a.unit1.id}/status"
    for rules in ("Quiet after 10", "Quiet after 11\nNo smoking"):
        manager.patch(prop, json={"house_rules": rules})
    for note in ("Water leak", "Plumber at 5:30"):
        manager.put(status, json={"status": "blocked", "note": note})
    rules_entry = _last(owner, "property.updated")
    note_entry = _last(owner, "unit.status_changed")
    assert rules_entry["details"]["house_rules"] == [
        "Quiet after 10",
        "Quiet after 11\nNo smoking",
    ]
    assert note_entry["details"]["note"] == ["Water leak", "Plumber at 5:30"]
    for entry in (rules_entry, note_entry):
        assert entry["actor_name"] == "Test manager" and entry["created_at"]


@pytest.mark.parametrize(
    ("typed", "secret"),
    [
        ("Wi-Fi password: Mango#88", "Mango#88"),
        ("WIFI - Mango#88", "Mango#88"),
        ("Passcode Mango88", "Mango88"),
        ("The gate code is 4471", "4471"),
        ("4471 is the gate code", "4471"),
        ("Locker PIN 4471", "4471"),
        ("पासवर्ड Mango88", "Mango88"),
        ("OTP 992817", "992817"),
        ("Call +91 98765 43210", "98765"),
        ("Aadhaar 1234-5678-9012", "5678"),
        ("PAN ABCDE1234F", "ABCDE1234F"),
        ("Passport M1234567", "M1234567"),
        ("Mail guest@example.test", "guest@example.test"),
    ],
)
def test_private_text_is_hidden_in_the_log(
    typed: str, secret: str, a: Tenant, sign_in: SignIn, db: Session
) -> None:
    manager = sign_in(a.manager)
    prop = f"/api/properties/{a.p1.id}"
    text_ = f"Be kind\n{typed}"
    status = f"{prop}/units/{a.unit1.id}/status"
    assert manager.patch(prop, json={"house_rules": text_, "address": text_}).status_code == 200
    assert manager.put(status, json={"status": "blocked", "note": typed}).status_code == 200
    # Also as the old value.
    manager.patch(prop, json={"house_rules": "Be kind", "address": "Be kind"})
    manager.put(status, json={"status": "blocked"})
    rows = db.scalars(
        select(AuditLog).where(
            AuditLog.business_id == a.business.id,
            AuditLog.action.in_(["property.updated", "unit.status_changed"]),
        )
    ).all()
    assert len(rows) == 4
    logged = json.dumps(
        [{k: v for k, v in r.details.items() if k != "property_id"} for r in rows],
        ensure_ascii=False,
    )
    assert secret not in logged and "[hidden]" in logged and "Be kind" in logged


def test_changing_only_a_hidden_part_is_still_logged(a: Tenant, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    prop = f"/api/properties/{a.p1.id}"
    for word in ("Mango88", "Papaya99"):
        owner.patch(prop, json={"house_rules": f"Wi-Fi password: {word}"})
    assert _last(owner, "property.updated")["details"]["house_rules"] == "changed"


@pytest.mark.parametrize(
    "value", ["Check-in 14:00 to 22:00", "Fine Rs 2500", "No pets. Max 4 guests", "Wi-Fi available"]
)
def test_ordinary_rules_are_readable(value: str) -> None:
    assert audit.hide_private(value) == value
