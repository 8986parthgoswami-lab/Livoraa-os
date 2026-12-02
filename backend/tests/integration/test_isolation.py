"""Milestone 1 acceptance: cross-tenant and unauthorized property access is denied."""

import uuid
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import AuditLog, AuthSession, Property, PropertyAssignment, Unit, User
from tests.integration.conftest import SignIn, Tenant, ids, unique

pytestmark = pytest.mark.integration

ROLES = ["owner", "manager", "reception", "housekeeping"]
VIEWERS = ["owner", "manager", "reception"]


# --- Cross-tenant ---------------------------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
def test_no_role_reaches_another_business_by_id(
    role: str, a: Tenant, b: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.user(role))
    p, u = b.p1.id, b.unit1.id
    calls: list[tuple[str, str, Any]] = [
        ("GET", f"/api/properties/{p}", None),
        ("PATCH", f"/api/properties/{p}", {"name": "Hijacked"}),
        ("GET", f"/api/properties/{p}/units", None),
        ("POST", f"/api/properties/{p}/units", {"name": "Hijacked", "kind": "room"}),
        ("PATCH", f"/api/properties/{p}/units/{u}", {"name": "Hijacked"}),
        # Own property in the path, other business's unit.
        ("PATCH", f"/api/properties/{a.p1.id}/units/{u}", {"name": "Hijacked"}),
        ("PATCH", f"/api/team/{b.manager.id}", {"is_active": False}),
        ("POST", f"/api/team/{b.manager.id}/reset-password", None),
    ]
    for method, url, body in calls:
        res = c.request(method, url, json=body)
        assert res.status_code in (403, 404), (method, url, res.status_code, res.text)
        if role == "owner":
            # Owners hold every capability, so only tenant scoping can be refusing here.
            assert res.status_code == 404, (method, url)
        assert b.p1.name not in res.text
    db.expire_all()
    assert db.get_one(Property, p).name == b.p1.name != "Hijacked"
    assert db.get_one(Unit, u).name == "101"
    member = db.get_one(User, b.manager.id)
    assert member.is_active and not member.must_change_password
    assert len(list(db.scalars(select(Unit).where(Unit.property_id == p)))) == 1


def test_lists_contain_only_own_business(a: Tenant, b: Tenant, sign_in: SignIn) -> None:
    for mine, other in ((a, b), (b, a)):
        c = sign_in(mine.owner)
        assert ids(c.get("/api/properties")) == {str(mine.p1.id), str(mine.p2.id)}
        assert ids(c.get("/api/cities")) == {str(mine.city.id)}
        assert ids(c.get("/api/team")) == {str(mine.user(r).id) for r in ROLES}
        text = c.get("/api/audit").text
        for role in ROLES:
            assert str(other.user(role).id) not in text
        assert str(other.p1.id) not in text


def test_cannot_reference_another_business_in_a_request_body(
    a: Tenant, b: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.owner)
    res = c.post("/api/properties", json={"name": unique("P"), "city_id": str(b.city.id)})
    assert res.status_code == 422
    res = c.patch(f"/api/properties/{a.p1.id}", json={"city_id": str(b.city.id)})
    assert res.status_code == 422
    res = c.patch(f"/api/team/{a.manager.id}", json={"property_ids": [str(b.p1.id)]})
    assert res.status_code == 422
    email = f"{unique('m')}@example.test"
    res = c.post(
        "/api/team",
        json={
            "full_name": "New Person",
            "role": "manager",
            "email": email,
            "property_ids": [str(b.p1.id)],
        },
    )
    assert res.status_code == 422
    assert db.scalar(select(User).where(User.email == email)) is None, "must roll back fully"
    # A mixed list is refused whole, and the previous assignment survives.
    res = c.patch(f"/api/team/{a.manager.id}", json={"property_ids": [str(a.p2.id), str(b.p1.id)]})
    assert res.status_code == 422
    db.expire_all()
    assigned = db.scalars(
        select(PropertyAssignment.property_id).where(PropertyAssignment.user_id == a.manager.id)
    )
    assert list(assigned) == [a.p1.id]


def test_business_id_cannot_be_supplied_by_the_client(
    a: Tenant, b: Tenant, sign_in: SignIn
) -> None:
    c = sign_in(a.owner)
    for url, body in (
        ("/api/cities", {"name": unique("C"), "state": "S"}),
        ("/api/properties", {"name": unique("P"), "city_id": str(a.city.id)}),
        (f"/api/properties/{a.p1.id}/units", {"name": unique("U"), "kind": "room"}),
    ):
        res = c.post(url, json=body | {"business_id": str(b.business.id)})
        assert res.status_code == 422


def test_same_names_allowed_in_different_businesses(a: Tenant, b: Tenant, sign_in: SignIn) -> None:
    body = {"name": unique("Shared"), "state": "S"}
    assert sign_in(a.owner).post("/api/cities", json=body).status_code == 201
    cb = sign_in(b.owner)
    assert cb.post("/api/cities", json=body).status_code == 201
    assert cb.post("/api/cities", json=body).status_code == 409


def test_database_itself_rejects_cross_tenant_rows(a: Tenant, b: Tenant, db: Session) -> None:
    """Even buggy application code cannot link two businesses."""
    aid = a.business.id
    bad: list[Any] = [
        Property(business_id=aid, city_id=b.city.id, name=unique("X")),
        Unit(business_id=aid, property_id=b.p1.id, name=unique("X"), kind="room"),
        PropertyAssignment(business_id=aid, user_id=a.manager.id, property_id=b.p1.id),
        PropertyAssignment(business_id=aid, user_id=b.manager.id, property_id=a.p2.id),
        AuditLog(business_id=aid, actor_user_id=b.owner.id, action="x", entity_type="x"),
        AuthSession(
            business_id=aid,
            user_id=b.owner.id,
            token_hash=uuid.uuid4().hex,
            auth_method="password",
            last_seen_at=a.business.created_at,
            expires_at=a.business.created_at,
        ),
    ]
    for row in bad:
        db.add(row)
        with pytest.raises(IntegrityError, match="same_business"):
            db.flush()
        db.rollback()


# --- Property scoping inside one business ---------------------------------------------------


@pytest.mark.parametrize("role", ["manager", "reception"])
def test_unassigned_property_is_invisible(role: str, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.user(role))
    assert ids(c.get("/api/properties")) == {str(a.p1.id)}
    assert c.get(f"/api/properties/{a.p1.id}").status_code == 200
    assert c.get(f"/api/properties/{a.p2.id}").status_code == 404
    assert c.get(f"/api/properties/{a.p2.id}/units").status_code == 404
    missing = c.get(f"/api/properties/{uuid.uuid4()}")
    hidden = c.get(f"/api/properties/{a.p2.id}")
    assert (missing.status_code, missing.json()) == (hidden.status_code, hidden.json())


def test_manager_cannot_edit_unassigned_property(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.manager)
    assert c.patch(f"/api/properties/{a.p2.id}", json={"address": "No"}).status_code == 404
    url = f"/api/properties/{a.p2.id}/units/{a.unit2.id}"
    assert c.patch(url, json={"capacity": 9}).status_code == 404
    # Unit of an unassigned property through an assigned property's path.
    url = f"/api/properties/{a.p1.id}/units/{a.unit2.id}"
    assert c.patch(url, json={"capacity": 9}).status_code == 404
    db.expire_all()
    assert db.get_one(Unit, a.unit2.id).capacity is None


def test_manager_cannot_see_or_use_cities_outside_scope(a: Tenant, sign_in: SignIn) -> None:
    other = sign_in(a.owner).post("/api/cities", json={"name": unique("Far"), "state": "S"})
    c = sign_in(a.manager)
    assert ids(c.get("/api/cities")) == {str(a.city.id)}
    res = c.patch(f"/api/properties/{a.p1.id}", json={"city_id": other.json()["id"]})
    assert res.status_code == 403


def test_assignment_changes_apply_to_existing_sessions(a: Tenant, sign_in: SignIn) -> None:
    owner, manager = sign_in(a.owner), sign_in(a.manager)
    url = f"/api/team/{a.manager.id}"
    assert owner.patch(url, json={"property_ids": [str(a.p2.id)]}).status_code == 200
    assert ids(manager.get("/api/properties")) == {str(a.p2.id)}
    assert owner.patch(url, json={"property_ids": []}).status_code == 200
    assert ids(manager.get("/api/properties")) == set()
    assert manager.get(f"/api/properties/{a.p1.id}").status_code == 404


def test_deactivated_property_disappears_for_staff(a: Tenant, sign_in: SignIn) -> None:
    owner, reception = sign_in(a.owner), sign_in(a.reception)
    res = owner.patch(f"/api/properties/{a.p1.id}", json={"is_active": False})
    assert res.status_code == 200
    assert reception.get(f"/api/properties/{a.p1.id}").status_code == 404
    assert str(a.p1.id) in ids(owner.get("/api/properties"))


# --- Role matrix ----------------------------------------------------------------------------


def _matrix(a: Tenant) -> list[tuple[str, str, Any, set[str], int]]:
    p = f"/api/properties/{a.p1.id}"
    return [
        ("GET", "/api/cities", None, set(VIEWERS), 200),
        ("POST", "/api/cities", {"name": unique("C"), "state": "S"}, {"owner"}, 201),
        ("GET", "/api/properties", None, set(VIEWERS), 200),
        (
            "POST",
            "/api/properties",
            {"name": unique("P"), "city_id": str(a.city.id)},
            {"owner"},
            201,
        ),
        ("GET", p, None, set(VIEWERS), 200),
        ("PATCH", p, {"name": unique("P")}, {"owner"}, 200),
        ("PATCH", p, {"city_id": str(a.city.id)}, {"owner"}, 200),
        ("PATCH", p, {"timezone": "Asia/Kolkata"}, {"owner"}, 200),
        ("PATCH", p, {"address": unique("Road")}, {"owner", "manager"}, 200),
        ("PATCH", p, {"is_active": True}, {"owner"}, 200),
        ("GET", f"{p}/units", None, set(VIEWERS), 200),
        ("POST", f"{p}/units", {"name": unique("U"), "kind": "room"}, {"owner"}, 201),
        (
            "PATCH",
            f"{p}/units/{a.unit1.id}",
            {"name": unique("U")},
            {"owner"},
            200,
        ),
        ("PATCH", f"{p}/units/{a.unit1.id}", {"capacity": 2}, {"owner", "manager"}, 200),
        (
            "PUT",
            f"{p}/units/{a.unit1.id}/status",
            {"status": "cleaning"},
            {"owner", "manager"},
            200,
        ),
        ("GET", f"{p}/units/{a.unit1.id}/qr", None, {"owner", "manager"}, 200),
        ("POST", f"{p}/units/{a.unit1.id}/qr/replace", None, {"owner"}, 204),
        ("GET", f"{p}/photos", None, set(VIEWERS), 200),
        ("PATCH", f"{p}/units/{a.unit1.id}", {"is_active": True}, {"owner"}, 200),
        ("GET", "/api/team", None, {"owner"}, 200),
        (
            "POST",
            "/api/team",
            {"full_name": "N", "role": "reception", "email": f"{unique('n')}@example.test"},
            {"owner"},
            201,
        ),
        ("PATCH", f"/api/team/{a.housekeeping.id}", {"full_name": "N"}, {"owner"}, 200),
        ("GET", "/api/audit", None, {"owner"}, 200),
    ]


@pytest.mark.parametrize("role", ROLES)
def test_role_matrix(role: str, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.user(role))
    for method, url, body, allowed, ok in _matrix(a):
        res = c.request(method, url, json=body)
        expected = ok if role in allowed else 403
        assert res.status_code == expected, (role, method, url, res.text)


def test_staff_cannot_reset_passwords(a: Tenant, sign_in: SignIn) -> None:
    for role in ("manager", "reception", "housekeeping"):
        res = sign_in(a.user(role)).post(f"/api/team/{a.owner.id}/reset-password")
        assert res.status_code == 403


def test_every_business_route_requires_sign_in(app: FastAPI, anon: TestClient) -> None:
    """Walks the real API schema so a newly added unprotected route fails this test."""
    public = {
        "/api/health",
        "/api/health/ready",
        "/api/auth/login",
        "/api/auth/otp/request",
        "/api/auth/otp/verify",
    }
    checked = 0
    for path, methods in app.openapi()["paths"].items():
        if path in public:
            continue
        for method in methods:
            url = path
            for name in ("property_id", "unit_id", "user_id", "city_id", "photo_id"):
                url = url.replace("{" + name + "}", str(uuid.uuid4()))
            res = anon.request(method.upper(), url)
            assert res.status_code == 401, (method, path, res.status_code)
            checked += 1
    assert checked >= 22
