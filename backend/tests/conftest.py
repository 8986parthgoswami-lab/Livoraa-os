"""Shared test setup.

Unit tests point DATABASE_URL at an address where nothing listens, so they never touch a
real database. Integration tests use TEST_DATABASE_URL and are skipped (with a visible
reason) when it is not set.
"""

import os
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

# Unreachable on purpose: port 1 on loopback refuses immediately.
UNREACHABLE_DB = "postgresql+psycopg://test:test@127.0.0.1:1/none"

os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = UNREACHABLE_DB
os.environ["DB_CONNECT_TIMEOUT"] = "1"
os.environ["OTP_SENDER"] = "disabled"
os.environ["SESSION_IDLE_HOURS"] = "72"
os.environ["ICAL_SYNC_MINUTES"] = "0"
os.environ["PUBLIC_APP_URL"] = "http://localhost:5173"


def _clear_caches() -> None:
    from app.core.config import get_settings
    from app.db.session import get_engine

    if get_engine.cache_info().currsize:
        get_engine().dispose()
    get_engine.cache_clear()
    get_settings.cache_clear()


@pytest.fixture
def client() -> Iterator[TestClient]:
    _clear_caches()
    from app.main import create_app

    with TestClient(create_app()) as c:
        yield c
    _clear_caches()


@pytest.fixture
def test_database_url(monkeypatch: pytest.MonkeyPatch) -> Iterator[str]:
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL not set; integration test not run")
    monkeypatch.setenv("DATABASE_URL", url)
    _clear_caches()
    yield url
    _clear_caches()
