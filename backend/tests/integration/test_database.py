"""Integration tests against a real PostgreSQL (TEST_DATABASE_URL).

WARNING: these run migrations up and down on the target database. Point TEST_DATABASE_URL
at a disposable database, never at development or production data.
"""

from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

HEAD = "0002"
BACKEND_DIR = Path(__file__).resolve().parents[2]

pytestmark = pytest.mark.integration


def _alembic_config(url: str) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    return cfg


def _current_revision(url: str) -> str | None:
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            exists = conn.execute(text("SELECT to_regclass('alembic_version')")).scalar()
            if exists is None:
                return None
            return conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
    finally:
        engine.dispose()


def test_migrations_upgrade_and_downgrade(test_database_url: str) -> None:
    cfg = _alembic_config(test_database_url)
    command.upgrade(cfg, "head")
    assert _current_revision(test_database_url) == HEAD
    command.downgrade(cfg, "base")
    assert _current_revision(test_database_url) is None
    command.upgrade(cfg, "head")
    assert _current_revision(test_database_url) == HEAD


def test_models_match_migrations(test_database_url: str) -> None:
    """Fails if a model changed without a migration."""
    cfg = _alembic_config(test_database_url)
    command.upgrade(cfg, "head")
    command.check(cfg)


def test_readiness_ok_with_real_database(test_database_url: str) -> None:
    from app.main import create_app

    with TestClient(create_app()) as c:
        res = c.get("/api/health/ready")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "database": "ok"}


def test_session_timezone_is_utc(test_database_url: str) -> None:
    from app.db.session import get_engine

    with get_engine().connect() as conn:
        assert conn.execute(text("SHOW timezone")).scalar() == "UTC"
