"""Milestone 2: property details, unit details, status, QR codes and photos."""

import io
import re
import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api import photos as photos_api
from app.models import AuditLog, Photo, Property, Unit
from app.services import images
from tests.integration.conftest import SignIn, Tenant, ids, unique

pytestmark = pytest.mark.integration

ROLES = ["owner", "manager", "reception", "housekeeping"]


@pytest.fixture(autouse=True)
def uploads(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Every test stores files in its own throwaway folder."""
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))
    return tmp_path


def picture(fmt: str = "JPEG", size: tuple[int, int] = (40, 30), **save: Any) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, "olive").save(out, fmt, **save)
    return out.getvalue()


def unit_url(t: Tenant, n: int = 1) -> str:
    prop, unit = (t.p1, t.unit1) if n == 1 else (t.p2, t.unit2)
    return f"/api/properties/{prop.id}/units/{unit.id}"


def photos_url(t: Tenant, n: int = 1) -> str:
    return f"/api/properties/{(t.p1 if n == 1 else t.p2).id}/photos"


def files(root: Path) -> list[Path]:
    return [p for p in root.rglob("*") if p.is_file()]


# --- Property details -----------------------------------------------------------------------

DETAILS = {
    "address": "12 Test Road\nTestville",
    "map_link": "https://maps.example.test/x",
    "caretaker_name": "Test Caretaker",
    "caretaker_phone": "+919876500000",
    "checkin_time": "14:00:00",
    "checkout_time": "11:00:00",
    "checkin_instructions": "Ring the bell.",
    "house_rules": "No smoking.\nQuiet after 10.",
    "accent_color": "#2f4a36",
}


def test_manager_edits_property_details_and_clears_them(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.manager)
    url = f"/api/properties/{a.p1.id}"
    res = c.patch(url, json=DETAILS)
    assert res.status_code == 200, res.text
    assert DETAILS.items() <= c.get(url).json().items()
    res = c.patch(url, json=dict.fromkeys(DETAILS))
    assert res.status_code == 200
    assert all(res.json()[field] is None for field in DETAILS)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("map_link", "javascript:alert(1)"),
        ("map_link", "http://maps.example.test"),
        ("map_link", "HTTPS://maps.example.test"),
        ("map_link", "https://"),
        ("map_link", "https://[bad"),
        ("accent_color", "red"),
        ("accent_color", "#12345g"),
        ("caretaker_phone", "12"),
        ("checkin_time", "25:00"),
        ("checkin_time", "14:00:00+05:30"),
        ("address", "x\x00y"),
        ("house_rules", "x" * 4001),
        ("name", None),
        ("timezone", "Mars/Base"),
    ],
)
def test_bad_property_details_rejected(field: str, value: Any, a: Tenant, sign_in: SignIn) -> None:
    res = sign_in(a.owner).patch(f"/api/properties/{a.p1.id}", json={field: value})
    assert res.status_code == 422, res.text


def test_caretaker_contact_stays_out_of_the_log(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    c.patch(f"/api/properties/{a.p1.id}", json=DETAILS)
    log = c.get("/api/audit").text
    assert "caretaker_phone" in log
    assert "9876500000" not in log and "Test Caretaker" not in log
    assert "Ring the bell" not in log, "check-in instructions can hold door codes"


def _entries(c: TestClient, action: str) -> list[dict[str, Any]]:
    return [r for r in c.get("/api/audit").json() if r["action"] == action]


def test_log_shows_old_and_new_property_details(a: Tenant, sign_in: SignIn) -> None:
    manager = sign_in(a.manager)
    url = f"/api/properties/{a.p1.id}"
    manager.patch(url, json={"address": "1 Old Road", "house_rules": "Quiet"})
    manager.patch(url, json={"address": "2 New Road", "house_rules": None, "checkin_time": "14:00"})
    entry = _entries(sign_in(a.owner), "property.updated")[0]
    assert entry["details"] == {
        "address": ["1 Old Road", "2 New Road"],
        "house_rules": ["Quiet", None],
        "checkin_time": [None, "14:00:00"],
    }
    assert (entry["actor_name"], entry["actor_role"]) == ("Test manager", "manager")
    assert entry["subject"] == a.p1.name and entry["created_at"]


def test_log_shows_old_and_new_unit_details(a: Tenant, sign_in: SignIn) -> None:
    manager, owner = sign_in(a.manager), sign_in(a.owner)
    manager.patch(unit_url(a), json={"base_rate": "1800", "capacity": 2, "amenities": ["AC"]})
    manager.patch(unit_url(a), json={"base_rate": "2000", "capacity": 3, "amenities": ["TV", "AC"]})
    entry = _entries(owner, "unit.updated")[0]
    assert entry["details"] == {
        "base_rate": ["1800.00", "2000"],
        "capacity": [2, 3],
        "amenities": [["AC"], ["TV", "AC"]],
        "property_id": str(a.p1.id),
    }
    assert entry["subject"] == f"{a.p1.name} · {a.unit1.name}"
    manager.put(f"{unit_url(a)}/status", json={"status": "blocked", "note": "Leak"})
    manager.put(f"{unit_url(a)}/status", json={"status": "blocked", "note": "Fixed"})
    second, first = (e["details"] for e in _entries(owner, "unit.status_changed"))
    assert first["status"] == ["vacant_ready", "blocked"] and first["note"] == [None, "Leak"]
    assert second["note"] == ["Leak", "Fixed"] and "status" not in second


def test_log_names_come_only_from_own_business(
    a: Tenant, b: Tenant, sign_in: SignIn, db: Session
) -> None:
    db.add(
        AuditLog(
            business_id=a.business.id,
            action="unit.updated",
            entity_type="unit",
            entity_id=b.unit1.id,
            details={"property_id": str(b.p1.id), "city_id": [str(a.city.id), str(b.city.id)]},
        )
    )
    db.commit()
    entry = _entries(sign_in(a.owner), "unit.updated")[0]
    assert entry["subject"] is None
    assert entry["names"] == {str(a.city.id): a.city.name}


def test_log_names_the_unit_of_a_deleted_photo(a: Tenant, sign_in: SignIn) -> None:
    manager = sign_in(a.manager)
    url = photos_url(a)
    photo = manager.post(url, params={"unit_id": str(a.unit1.id)}, content=picture()).json()
    manager.delete(f"{url}/{photo['id']}")
    entry = _entries(sign_in(a.owner), "photo.deleted")[0]
    assert entry["subject"] == f"{a.p1.name} · {a.unit1.name}"


def test_city_rename_is_owner_only_and_scoped(a: Tenant, b: Tenant, sign_in: SignIn) -> None:
    url, name = f"/api/cities/{a.city.id}", unique("Renamed")
    assert sign_in(a.manager).patch(url, json={"name": name}).status_code == 403
    assert sign_in(b.owner).patch(url, json={"name": name}).status_code == 404
    assert sign_in(a.owner).patch(url, json={"name": name}).json()["name"] == name


# --- Units ----------------------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["room", "apartment_suite"])
def test_owner_creates_unit_with_details(kind: str, a: Tenant, sign_in: SignIn) -> None:
    body = {
        "name": unique("U"),
        "kind": kind,
        "capacity": 3,
        "base_rate": "2499.50",
        "tax_rate": "12.00",
        "amenities": ["Wi-Fi", " AC ", "wi-fi"],
    }
    res = sign_in(a.owner).post(f"/api/properties/{a.p1.id}/units", json=body)
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["status"] == "vacant_ready"
    assert (data["base_rate"], data["tax_rate"]) == ("2499.50", "12.00")
    assert data["amenities"] == ["Wi-Fi", "AC"]
    assert "qr_token" not in data


@pytest.mark.parametrize(
    "bad",
    [
        {"capacity": 0},
        {"capacity": 101},
        {"base_rate": "-1"},
        {"base_rate": "1.005"},
        {"base_rate": "NaN"},
        {"base_rate": "99999999999"},
        {"tax_rate": "100.01"},
        {"amenities": ["x"] * 41},
        {"amenities": [""]},
        {"amenities": None},
        {"kind": "parent_apartment"},
        {"status": "occupied"},
        {"qr_token": "x" * 40},
    ],
)
def test_bad_unit_details_rejected(bad: dict[str, Any], a: Tenant, sign_in: SignIn) -> None:
    assert sign_in(a.owner).patch(unit_url(a), json=bad).status_code == 422


def test_manager_edits_operational_unit_details_only(
    a: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.manager)
    ok = {"capacity": 2, "base_rate": "1800.00", "amenities": ["AC"]}
    assert c.patch(unit_url(a), json=ok).status_code == 200
    for owner_only in (
        {"name": "Renamed"},
        {"kind": "apartment_suite"},
        {"tax_rate": "5"},
        {"is_active": False},
        {"capacity": 4, "name": "Mixed"},  # refused whole
    ):
        assert c.patch(unit_url(a), json=owner_only).status_code == 403
    db.expire_all()
    unit = db.get_one(Unit, a.unit1.id)
    assert (unit.name, unit.kind, unit.capacity, unit.is_active) == ("101", "room", 2, True)
    assert sign_in(a.reception).patch(unit_url(a), json=ok).status_code == 403


def test_rate_change_is_audited(a: Tenant, sign_in: SignIn) -> None:
    manager = sign_in(a.manager)
    manager.patch(unit_url(a), json={"base_rate": "1800"})
    manager.patch(unit_url(a), json={"base_rate": "1800.00"})  # same amount: no new entry
    rows = sign_in(a.owner).get("/api/audit").json()
    entries = [r for r in rows if r["action"] == "unit.updated"]
    assert len(entries) == 1
    assert entries[0]["details"]["base_rate"] == [None, "1800"]
    assert entries[0]["actor_name"] == "Test manager"


def test_units_are_atomic(db: Session) -> None:
    """No parent/child unit link may exist in V1 (PRD 2.2)."""
    columns = {c.name for c in Unit.__table__.columns}
    assert not any("parent" in c for c in columns)
    targets = {fk.column.table.name for fk in Unit.__table__.foreign_keys}
    assert targets == {"properties"}


# --- Status ---------------------------------------------------------------------------------


@pytest.mark.parametrize("role", ["owner", "manager"])
def test_manual_status_override(role: str, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.user(role))
    for status in ("occupied", "needs_cleaning", "cleaning", "vacant_ready"):
        res = c.put(f"{unit_url(a)}/status", json={"status": status})
        assert res.status_code == 200 and res.json()["status"] == status
    body = {"status": "blocked", "note": "Water leak"}
    data = c.put(f"{unit_url(a)}/status", json=body).json()
    assert (data["status"], data["status_note"]) == ("blocked", "Water leak")
    data = c.put(f"{unit_url(a)}/status", json={"status": "vacant_ready"}).json()
    assert data["status_note"] is None, "an old note must not linger"
    assert c.put(f"{unit_url(a)}/status", json={"status": "nonsense"}).status_code == 422


def test_status_change_is_audited_once(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.manager)
    for _ in range(2):
        c.put(f"{unit_url(a)}/status", json={"status": "cleaning"})
    logs = db.scalars(
        select(AuditLog).where(
            AuditLog.action == "unit.status_changed", AuditLog.entity_id == a.unit1.id
        )
    ).all()
    assert len(logs) == 1 and logs[0].actor_user_id == a.manager.id
    assert logs[0].details["status"] == ["vacant_ready", "cleaning"]
    assert logs[0].details["source"] == "manual"


# --- QR codes -------------------------------------------------------------------------------


def test_qr_is_unique_unguessable_and_not_in_lists(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.owner)
    res = c.get(f"{unit_url(a)}/qr")
    assert res.headers["cache-control"] == "no-store"
    qr = res.json()
    token = qr["url"].rsplit("/q/", 1)[1]
    assert re.fullmatch(r"[A-Za-z0-9_-]{32}", token)
    assert str(a.unit1.id) not in qr["url"]
    assert "<svg" in qr["svg"] and "<script" not in qr["svg"]
    assert qr["ready_to_print"] is False, "localhost codes must be flagged"
    assert token not in c.get(f"/api/properties/{a.p1.id}/units").text
    assert token not in c.get("/api/audit").text
    tokens = list(db.scalars(select(Unit.qr_token)))
    assert len(tokens) == len(set(tokens))


def test_qr_uses_configured_public_address(
    a: Tenant, sign_in: SignIn, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PUBLIC_APP_URL", "https://app.example.test/")
    from app.core.config import get_settings

    get_settings.cache_clear()
    qr = sign_in(a.owner).get(f"{unit_url(a)}/qr").json()
    assert qr["url"].startswith("https://app.example.test/q/") and qr["ready_to_print"] is True


def test_replacing_a_qr_is_owner_only(a: Tenant, sign_in: SignIn) -> None:
    owner, manager = sign_in(a.owner), sign_in(a.manager)
    before = manager.get(f"{unit_url(a)}/qr").json()["url"]
    assert manager.post(f"{unit_url(a)}/qr/replace").status_code == 403
    assert manager.get(f"{unit_url(a)}/qr").json()["url"] == before
    assert owner.post(f"{unit_url(a)}/qr/replace").status_code == 204
    after = owner.get(f"{unit_url(a)}/qr").json()["url"]
    assert after != before
    assert after.rsplit("/", 1)[1] not in owner.get("/api/audit").text
    assert sign_in(a.reception).get(f"{unit_url(a)}/qr").status_code == 403


# --- Photos ---------------------------------------------------------------------------------


def test_photo_round_trip(a: Tenant, sign_in: SignIn, uploads: Path) -> None:
    manager = sign_in(a.manager)
    base = photos_url(a)
    for fmt in ("JPEG", "PNG", "WEBP"):
        res = manager.post(base, content=picture(fmt), params={"unit_id": str(a.unit1.id)})
        assert res.status_code == 201, res.text
    prop_photo = manager.post(base, content=picture()).json()
    assert prop_photo["unit_id"] is None
    listed = sign_in(a.reception).get(base).json()
    assert [p["unit_id"] for p in listed] == [str(a.unit1.id)] * 3 + [None]
    assert "storage_key" not in listed[0]
    res = sign_in(a.reception).get(f"{base}/{prop_photo['id']}")
    assert res.headers["content-type"] == "image/jpeg"
    assert res.headers["x-content-type-options"] == "nosniff"
    assert "private" in res.headers["cache-control"]
    assert Image.open(io.BytesIO(res.content)).size == (40, 30)
    assert len(files(uploads)) == 4
    assert manager.delete(f"{base}/{prop_photo['id']}").status_code == 204
    assert manager.get(f"{base}/{prop_photo['id']}").status_code == 404
    assert len(files(uploads)) == 3


def test_upload_drops_location_and_shrinks(a: Tenant, sign_in: SignIn) -> None:
    exif = Image.Exif()
    exif[0x010F] = "SecretCamera"
    exif.get_ifd(0x8825)[1] = "N"
    data = picture(size=(2400, 1200), exif=exif, comment=b"secret comment")
    assert b"SecretCamera" in data
    c = sign_in(a.owner)
    photo = c.post(photos_url(a), content=data).json()
    stored = c.get(f"{photos_url(a)}/{photo['id']}").content
    assert b"SecretCamera" not in stored and b"secret comment" not in stored
    result = Image.open(io.BytesIO(stored))
    assert not result.getexif() and result.size == (1600, 800)


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"not an image",
        b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>",
        picture()[:200],
        picture("GIF"),
    ],
    ids=["empty", "text", "svg", "truncated", "gif"],
)
def test_non_pictures_rejected(
    data: bytes, a: Tenant, sign_in: SignIn, uploads: Path, db: Session
) -> None:
    res = sign_in(a.owner).post(photos_url(a), content=data)
    assert res.status_code == 422, res.text
    assert files(uploads) == []
    assert db.scalar(select(func.count()).where(Photo.property_id == a.p1.id)) == 0


def test_size_limits(
    a: Tenant, sign_in: SignIn, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    c = sign_in(a.owner)
    assert c.post(photos_url(a), content=b"x" * (images.MAX_BYTES + 1)).status_code == 413
    monkeypatch.setattr(images, "MAX_PIXELS", 100)
    assert c.post(photos_url(a), content=picture()).status_code == 422
    assert files(uploads) == []


def test_logo_is_replaced_not_duplicated(a: Tenant, sign_in: SignIn, uploads: Path) -> None:
    c = sign_in(a.owner)
    base = photos_url(a)
    first = c.post(base, content=picture("PNG"), params={"purpose": "logo"}).json()
    second = c.post(base, content=picture("PNG"), params={"purpose": "logo"}).json()
    assert ids(c.get(base)) == {second["id"]}
    assert c.get(f"{base}/{first['id']}").status_code == 404
    assert len(files(uploads)) == 1
    params = {"purpose": "logo", "unit_id": str(a.unit1.id)}
    assert c.post(base, content=picture(), params=params).status_code == 422


def test_photo_limit_holds_under_parallel_uploads(
    a: Tenant, sign_in: SignIn, uploads: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(photos_api, "MAX_PHOTOS", 3)
    clients = [sign_in(a.owner) for _ in range(6)]
    with ThreadPoolExecutor(6) as pool:
        codes = list(
            pool.map(lambda c: c.post(photos_url(a), content=picture()).status_code, clients)
        )
    assert sorted(codes) == [201] * 3 + [409] * 3
    assert len(files(uploads)) == 3


def test_anonymous_upload_is_refused_before_reading(anon: TestClient, a: Tenant) -> None:
    res = anon.post(photos_url(a), content=b"x" * (images.MAX_BYTES + 1))
    assert res.status_code == 401


# --- Isolation ------------------------------------------------------------------------------


def _calls(t: Tenant, n: int, photo_id: str) -> Iterator[tuple[str, str, dict[str, Any]]]:
    unit, base = unit_url(t, n), photos_url(t, n)
    unit_id = str((t.unit1 if n == 1 else t.unit2).id)
    yield "PATCH", unit, {"json": {"capacity": 9}}
    yield "PUT", f"{unit}/status", {"json": {"status": "blocked"}}
    yield "GET", f"{unit}/qr", {}
    yield "POST", f"{unit}/qr/replace", {}
    yield "GET", base, {}
    yield "POST", base, {"content": picture()}
    yield "POST", base, {"content": picture(), "params": {"unit_id": unit_id}}
    yield "POST", base, {"content": picture(), "params": {"purpose": "logo"}}
    yield "GET", f"{base}/{photo_id}", {}
    yield "DELETE", f"{base}/{photo_id}", {}


def _snapshot(db: Session, t: Tenant, n: int) -> tuple[Any, ...]:
    db.expire_all()
    unit = db.get_one(Unit, (t.unit1 if n == 1 else t.unit2).id)
    count = db.scalar(select(func.count()).where(Photo.property_id == unit.property_id))
    return unit.capacity, unit.status, unit.qr_token, count


@pytest.mark.parametrize("role", ROLES)
def test_other_business_cannot_touch_units_or_photos(
    role: str, a: Tenant, b: Tenant, sign_in: SignIn, db: Session
) -> None:
    photo = sign_in(b.owner).post(photos_url(b), content=picture()).json()["id"]
    before = _snapshot(db, b, 1)
    c = sign_in(a.user(role))
    for method, url, kwargs in _calls(b, 1, photo):
        res = c.request(method, url, **kwargs)
        assert res.status_code in (403, 404), (role, method, url, res.status_code)
        if role == "owner":
            assert res.status_code == 404, (method, url)
    assert _snapshot(db, b, 1) == before


@pytest.mark.parametrize("role", ["manager", "reception", "housekeeping"])
def test_staff_cannot_touch_unassigned_property(
    role: str, a: Tenant, sign_in: SignIn, db: Session
) -> None:
    photo = sign_in(a.owner).post(photos_url(a, 2), content=picture()).json()["id"]
    before = _snapshot(db, a, 2)
    c = sign_in(a.user(role))
    for method, url, kwargs in _calls(a, 2, photo):
        assert c.request(method, url, **kwargs).status_code in (403, 404), (method, url)
    assert _snapshot(db, a, 2) == before


def test_ids_cannot_be_smuggled_through_an_allowed_path(
    a: Tenant, b: Tenant, sign_in: SignIn, db: Session
) -> None:
    """Own property in the path, someone else's unit or photo in the rest."""
    hidden = sign_in(a.owner).post(photos_url(a, 2), content=picture()).json()["id"]
    foreign = sign_in(b.owner).post(photos_url(b), content=picture()).json()["id"]
    manager = sign_in(a.manager)
    for photo in (hidden, foreign):
        assert manager.get(f"{photos_url(a)}/{photo}").status_code == 404
        assert manager.delete(f"{photos_url(a)}/{photo}").status_code == 404
    for unit in (a.unit2, b.unit1):
        url = f"/api/properties/{a.p1.id}/units/{unit.id}"
        assert manager.get(f"{url}/qr").status_code == 404
        assert manager.put(f"{url}/status", json={"status": "blocked"}).status_code == 404
        res = manager.post(photos_url(a), content=picture(), params={"unit_id": str(unit.id)})
        assert res.status_code == 404
    assert db.scalar(select(func.count()).where(Photo.property_id == a.p1.id)) == 0


def test_reception_reads_but_never_writes(a: Tenant, sign_in: SignIn) -> None:
    photo = sign_in(a.owner).post(photos_url(a), content=picture()).json()["id"]
    c = sign_in(a.reception)
    allowed = {("GET", photos_url(a)), ("GET", f"{photos_url(a)}/{photo}")}
    for method, url, kwargs in _calls(a, 1, photo):
        expected = 200 if (method, url) in allowed else 403
        assert c.request(method, url, **kwargs).status_code == expected, (method, url)


def test_database_rejects_mismatched_photos(a: Tenant, b: Tenant, db: Session) -> None:
    def photo(**kw: Any) -> Photo:
        defaults = {"purpose": "photo", "content_type": "image/jpeg"}
        return Photo(**defaults, storage_key=uuid.uuid4().hex, **kw)

    aid = a.business.id
    for bad in (
        photo(business_id=aid, property_id=b.p1.id),
        photo(business_id=aid, property_id=a.p1.id, unit_id=b.unit1.id),
        photo(business_id=aid, property_id=a.p1.id, unit_id=a.unit2.id),  # wrong property
    ):
        db.add(bad)
        with pytest.raises(IntegrityError, match="same_business"):
            db.flush()
        db.rollback()


@pytest.mark.parametrize(
    "sql",
    [
        "UPDATE units SET status = 'x'",
        "UPDATE units SET base_rate = -1",
        "UPDATE units SET qr_token = 'short'",
        "UPDATE units SET capacity = 0",
        "UPDATE properties SET map_link = 'javascript:x'",
        "UPDATE properties SET accent_color = 'red'",
    ],
)
def test_database_rejects_invalid_values(sql: str, a: Tenant, db: Session) -> None:
    with pytest.raises(IntegrityError, match="ck_"):
        db.execute(text(sql))
    db.rollback()


def test_no_public_lookup_by_qr_token_yet(app: FastAPI, a: Tenant, anon: TestClient) -> None:
    """The guest portal is Milestone 8: no API may expose anything from a token today."""
    assert anon.get(f"/api/q/{a.unit1.qr_token}").status_code == 404
    assert anon.get(f"/q/{a.unit1.qr_token}").status_code == 404
    assert not any("token" in path for path in app.openapi()["paths"])


def test_deactivated_unit_is_kept(a: Tenant, sign_in: SignIn, db: Session) -> None:
    """'Deleting' a property or unit deactivates it, so later records keep their history."""
    c = sign_in(a.owner)
    assert c.patch(unit_url(a), json={"is_active": False}).json()["is_active"] is False
    for url in (unit_url(a), f"/api/properties/{a.p1.id}"):
        assert c.delete(url).status_code == 405
    assert db.get(Property, a.p1.id) is not None
