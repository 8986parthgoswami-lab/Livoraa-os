"""World builder for integration tests: two separate businesses with fake, random data."""

import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import delete, make_url
from sqlalchemy.orm import Session

from app.core.security import hash_secret
from app.models import (
    Business,
    City,
    LoginAttempt,
    Property,
    PropertyAssignment,
    Unit,
    User,
)

BACKEND_DIR = Path(__file__).resolve().parents[2]
PASSWORD = "violet-Tractor-91-lamp"  # noqa: S105  (test-only)
PASSWORD_HASH = hash_secret(PASSWORD)
HEADERS = {"X-Livoraa-Request": "1"}


def unique(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:10]}"


def fake_phone() -> str:
    return "+919" + str(uuid.uuid4().int)[:9]


@dataclass
class Tenant:
    business: Business
    city: City
    p1: Property
    p2: Property
    unit1: Unit
    unit2: Unit
    owner: User
    manager: User
    reception: User
    housekeeping: User

    def user(self, role: str) -> User:
        found = getattr(self, role)
        assert isinstance(found, User)
        return found


def make_tenant(db: Session) -> Tenant:
    """Non-owner users are assigned to p1 only."""
    b = Business(name=unique("Business"))
    db.add(b)
    db.flush()
    city = City(business_id=b.id, name=unique("City"), state="Test State")
    db.add(city)
    db.flush()
    props = [Property(business_id=b.id, city_id=city.id, name=unique("Property")) for _ in "12"]
    db.add_all(props)
    db.flush()
    units = [Unit(business_id=b.id, property_id=p.id, name="101", kind="room") for p in props]
    users = {
        role: User(
            business_id=b.id,
            role=role,
            full_name=f"Test {role}",
            email=f"{unique(role)}@example.test",
            phone=fake_phone(),
            password_hash=PASSWORD_HASH,
            must_change_password=False,
        )
        for role in ("owner", "manager", "reception", "housekeeping")
    }
    db.add_all([*units, *users.values()])
    db.flush()
    db.add_all(
        PropertyAssignment(business_id=b.id, user_id=u.id, property_id=props[0].id)
        for role, u in users.items()
        if role != "owner"
    )
    db.commit()
    return Tenant(b, city, props[0], props[1], units[0], units[1], **users)


@pytest.fixture
def db(test_database_url: str) -> Iterator[Session]:
    name = make_url(test_database_url).database or ""
    assert name.endswith("_test"), "Refusing to run: TEST_DATABASE_URL must name a *_test database"
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", test_database_url.replace("%", "%%"))
    command.upgrade(cfg, "head")
    from app.db.session import get_engine

    with Session(get_engine(), expire_on_commit=False) as session:
        # Throttling is per IP; earlier tests must not affect this one.
        session.execute(delete(LoginAttempt))
        session.commit()
        yield session


@pytest.fixture
def app(db: Session) -> FastAPI:
    from app.main import create_app

    return create_app()


@pytest.fixture
def a(db: Session) -> Tenant:
    return make_tenant(db)


@pytest.fixture
def b(db: Session) -> Tenant:
    return make_tenant(db)


SignIn = Callable[..., TestClient]


@pytest.fixture
def sign_in(app: FastAPI) -> Iterator[SignIn]:
    clients: list[TestClient] = []

    def _sign_in(user: User, password: str = PASSWORD) -> TestClient:
        c = TestClient(app, headers=HEADERS)
        clients.append(c)
        res = c.post("/api/auth/login", json={"identifier": user.email, "password": password})
        assert res.status_code == 200, res.text
        return c

    yield _sign_in
    for c in clients:
        c.close()


@pytest.fixture
def anon(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, headers=HEADERS) as c:
        yield c


def ids(response: Any) -> set[str]:
    assert response.status_code == 200, response.text
    return {row["id"] for row in response.json()}
