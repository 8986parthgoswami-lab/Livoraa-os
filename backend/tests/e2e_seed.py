"""Fake data for the browser tests (frontend/e2e). Test database only.

Usage (from backend/, with DATABASE_URL pointing at a *_test database):
    python -m tests.e2e_seed <output.json> <name> [<name> ...]

Brings the schema up to date, then adds one new fake business per name (properties, units, an
owner and a reception login with a random password) and writes the logins to the JSON file, keyed
by name. Each screen size tested gets its own business, so their bookings never clash, and every
run starts from new businesses, so earlier runs never get in the way.
"""

import json
import secrets
import sys
import uuid
from decimal import Decimal
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import delete, make_url
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_secret
from app.db.session import get_engine
from app.models import Business, City, LoginAttempt, Property, PropertyAssignment, Unit, User

BACKEND_DIR = Path(__file__).resolve().parents[1]


def seed(out: Path, names: list[str]) -> None:
    url = str(get_settings().database_url)
    name = make_url(url).database or ""
    if not name.endswith("_test"):
        raise SystemExit("Refusing to run: DATABASE_URL must name a *_test database.")
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(cfg, "head")

    password = f"e2e-{secrets.token_urlsafe(12)}-Aa1"
    logins: dict[str, dict[str, dict[str, str]]] = {}
    with Session(get_engine()) as db:
        # Sign-in throttling counts per address; old test runs must not lock this one out.
        db.execute(delete(LoginAttempt))
        for name in names:
            logins[name] = _business(db, password)
        db.commit()
    out.write_text(json.dumps(logins), encoding="utf-8")


def _business(db: Session, password: str) -> dict[str, dict[str, str]]:
    tag = uuid.uuid4().hex[:8]
    business = Business(name=f"E2E Stays {tag}")
    db.add(business)
    db.flush()
    city = City(business_id=business.id, name="Testpur", state="Test State")
    db.add(city)
    db.flush()
    garden = Property(business_id=business.id, city_id=city.id, name="Garden House")
    river = Property(business_id=business.id, city_id=city.id, name="River Flat")
    db.add_all([garden, river])
    db.flush()
    rooms = [("101", "2500"), ("102", "3000"), ("Suite", "5500")]
    db.add_all(
        Unit(
            business_id=business.id,
            property_id=garden.id,
            name=room,
            kind="room",
            capacity=3,
            base_rate=Decimal(rate),
        )
        for room, rate in rooms
    )
    db.add(
        Unit(
            business_id=business.id,
            property_id=river.id,
            name="Whole flat",
            kind="apartment_suite",
            capacity=4,
            base_rate=Decimal("4000"),
        )
    )
    users = {
        role: User(
            business_id=business.id,
            role=role,
            full_name=f"E2E {role.title()}",
            email=f"e2e-{role}-{tag}@example.test",
            password_hash=hash_secret(password),
            must_change_password=False,
        )
        for role in ("owner", "reception")
    }
    db.add_all(users.values())
    db.flush()
    db.add(
        PropertyAssignment(
            business_id=business.id, user_id=users["reception"].id, property_id=garden.id
        )
    )
    db.flush()
    return {
        role: {"email": f"e2e-{role}-{tag}@example.test", "password": password} for role in users
    }


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit("Usage: python -m tests.e2e_seed <output.json> <name> [<name> ...]")
    seed(Path(sys.argv[1]), sys.argv[2:])
