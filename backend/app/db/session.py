"""Database engine and connectivity helpers.

All timestamps are stored in UTC: every connection sets the session time zone to UTC.
"""

from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session

from app.core.config import get_settings


@lru_cache
def get_engine() -> Engine:
    settings = get_settings()
    return create_engine(
        str(settings.database_url),
        pool_pre_ping=True,
        # Errors in the server log must not contain personal data or password hashes.
        hide_parameters=True,
        connect_args={
            "connect_timeout": settings.db_connect_timeout,
            "options": "-c timezone=UTC",
        },
    )


def check_database() -> bool:
    """Return True if the database answers a trivial query."""
    try:
        with get_engine().connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        return False
    return True


def get_db() -> Iterator[Session]:
    """One session per request. Handlers commit explicitly; anything else rolls back."""
    with Session(get_engine(), expire_on_commit=False) as db:
        yield db
