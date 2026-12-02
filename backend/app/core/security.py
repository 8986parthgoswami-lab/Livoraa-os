"""Password hashing, password rules, tokens and login identifier normalisation."""

import hashlib
import re
import secrets
from functools import lru_cache

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.models import Role

_hasher = PasswordHasher()
MAX_PASSWORD = 128
_COMMON = ("password", "123456", "qwerty", "welcome", "admin", "letmein")


def hash_secret(value: str) -> str:
    return _hasher.hash(value)


def verify_secret(stored_hash: str, value: str) -> bool:
    try:
        return _hasher.verify(stored_hash, value)
    except (VerificationError, InvalidHashError):
        return False


@lru_cache
def dummy_hash() -> str:
    """Verified when the account does not exist, so both cases take similar time."""
    return hash_secret(secrets.token_hex(16))


def new_token() -> str:
    return secrets.token_urlsafe(32)


def sha256(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def new_qr_token() -> str:
    """Unguessable (192 random bits) and unrelated to the unit's name or number."""
    return secrets.token_urlsafe(24)


def new_temporary_password() -> str:
    return secrets.token_urlsafe(12)


def new_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def password_problem(
    password: str, role: str, *, name: str, email: str | None, phone: str | None
) -> str | None:
    """Return a user-facing reason the password is not acceptable, or None."""
    minimum = 12 if role in (Role.OWNER, Role.MANAGER) else 8
    if len(password) < minimum:
        return f"Use at least {minimum} characters."
    if len(password) > MAX_PASSWORD:
        return f"Use at most {MAX_PASSWORD} characters."
    lowered = password.lower()
    if len(set(lowered)) < 5 or any(word in lowered for word in _COMMON):
        return "That password is too easy to guess."
    personal = [part for part in name.lower().split() if len(part) >= 4]
    if email:
        personal.append(email.split("@")[0])
    if phone:
        personal.append(phone[-10:])
    if any(len(part) >= 4 and part in lowered for part in personal):
        return "Do not use your name, email or phone number in the password."
    return None


def normalize_phone(value: str) -> str:
    """Return E.164. Ten-digit Indian mobile numbers get +91. Raises ValueError if invalid."""
    digits = re.sub(r"[\s\-()]", "", value)
    if re.fullmatch(r"0?[6-9][0-9]{9}", digits):
        return "+91" + digits[-10:]
    if re.fullmatch(r"\+[1-9][0-9]{7,14}", digits):
        return digits
    raise ValueError("Enter a valid phone number.")


def normalize_email(value: str) -> str:
    email = value.strip().lower()
    if len(email) > 254 or not re.fullmatch(
        r"[^@\s\x00-\x1f]+@[^@\s\x00-\x1f.]+(\.[^@\s\x00-\x1f.]+)+", email
    ):
        raise ValueError("Enter a valid email address.")
    return email


def normalize_identifier(value: str) -> str:
    """Normalise a login identifier. Never raises: bad input simply matches no account."""
    try:
        return normalize_email(value) if "@" in value else normalize_phone(value)
    except ValueError:
        return value.strip().lower().replace("\x00", "")
