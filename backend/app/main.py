"""FastAPI application factory."""

import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError

from app.api.auth import router as auth_router
from app.api.bookings import router as bookings_router
from app.api.business import router as business_router
from app.api.deps import require_csrf_header
from app.api.documents import router as documents_router
from app.api.finance import router as finance_router
from app.api.health import router as health_router
from app.api.ical import public as ical_public_router
from app.api.ical import router as ical_router
from app.api.photos import router as photos_router
from app.api.properties import router as properties_router
from app.api.team import router as team_router
from app.core.config import get_settings
from app.core.middleware import SafetyMiddleware
from app.services.ical_sync import run_forever


def _validation_error(_: Request, exc: Exception) -> JSONResponse:
    """Like FastAPI's default, but never echoes submitted values (they may be passwords)."""
    errors = exc.errors() if isinstance(exc, RequestValidationError) else []
    return JSONResponse(
        {"detail": [{"loc": list(e["loc"]), "msg": e["msg"]} for e in errors]}, status_code=422
    )


def _integrity_error(_: Request, exc: Exception) -> JSONResponse:
    if isinstance(exc, IntegrityError) and isinstance(exc.orig, UniqueViolation):
        return JSONResponse({"detail": "That name or contact is already in use"}, status_code=409)
    raise exc


@asynccontextmanager
async def _lifespan(_: FastAPI) -> AsyncIterator[None]:
    stop = threading.Event()
    if get_settings().ical_sync_minutes > 0:
        threading.Thread(target=run_forever, args=(stop,), daemon=True, name="ical").start()
    yield
    stop.set()


def create_app() -> FastAPI:
    settings = get_settings()
    local = settings.app_env in ("development", "test")
    app = FastAPI(
        title="LIVORAA OS API",
        version="0.0.0",
        lifespan=_lifespan,
        # Interactive docs are useful locally but should not be public once deployed.
        docs_url="/api/docs" if local else None,
        redoc_url=None,
        openapi_url="/api/openapi.json" if local else None,
    )
    app.add_middleware(SafetyMiddleware, https=not local)
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(IntegrityError, _integrity_error)
    app.include_router(health_router)
    app.include_router(ical_public_router)
    for router in (
        auth_router,
        properties_router,
        photos_router,
        team_router,
        bookings_router,
        finance_router,
        business_router,
        documents_router,
        ical_router,
    ):
        app.include_router(router, dependencies=[Depends(require_csrf_header)])
    return app


app = create_app()
