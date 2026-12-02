"""Operator commands. There is no public sign-up: the first owner is created here.

Usage (from backend/):  python -m app.cli create-business
"""

import argparse
import getpass
import sys

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import hash_secret, normalize_email, password_problem
from app.db.session import get_engine
from app.models import Business, Role, User
from app.services import audit


def create_business(
    db: Session, *, business_name: str, owner_name: str, email: str, password: str
) -> Business:
    business_name, owner_name = business_name.strip(), owner_name.strip()
    if not business_name or not owner_name:
        raise ValueError("Business name and owner name are required.")
    if len(business_name) > 120 or len(owner_name) > 120:
        raise ValueError("Names can be at most 120 characters.")
    email = normalize_email(email)
    problem = password_problem(password, Role.OWNER, name=owner_name, email=email, phone=None)
    if problem:
        raise ValueError(problem)
    business = Business(name=business_name)
    db.add(business)
    db.flush()
    owner = User(
        business_id=business.id,
        role=Role.OWNER.value,
        full_name=owner_name,
        email=email,
        password_hash=hash_secret(password),
        must_change_password=False,
    )
    db.add(owner)
    db.flush()
    audit.record(
        db,
        business_id=business.id,
        actor_user_id=None,
        action="business.created",
        entity_type="business",
        entity_id=business.id,
        details={"via": "cli"},
    )
    db.commit()
    return business


def main() -> int:
    parser = argparse.ArgumentParser(prog="app.cli")
    parser.add_argument("command", choices=["create-business"])
    parser.parse_args()
    business_name = input("Business name: ")
    owner_name = input("Owner full name: ")
    email = input("Owner email: ")
    password = getpass.getpass("Owner password (12+ characters, hidden while typing): ")
    if getpass.getpass("Repeat password: ") != password:
        print("Passwords do not match.", file=sys.stderr)
        return 1
    try:
        with Session(get_engine()) as db:
            create_business(
                db,
                business_name=business_name,
                owner_name=owner_name,
                email=email,
                password=password,
            )
    except ValueError as exc:
        print(exc, file=sys.stderr)
        return 1
    except IntegrityError:
        print("That email is already in use.", file=sys.stderr)
        return 1
    print("Created. You can now sign in.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
