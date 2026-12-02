"""Health endpoints.

- /api/health        liveness: the process is up. Never touches the database.
- /api/health/ready  readiness: the database is reachable. Returns 503 otherwise.

Responses deliberately contain no connection strings, hostnames or error details.
"""

from typing import Literal

from fastapi import APIRouter, Response, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from app.db.session import check_database

router = APIRouter(prefix="/api/health", tags=["health"])


class LivenessResponse(BaseModel):
    status: Literal["ok"]
    service: Literal["livoraa-os-api"]


class ReadinessResponse(BaseModel):
    status: Literal["ok", "unavailable"]
    database: Literal["ok", "unavailable"]


@router.get("", response_model=LivenessResponse)
def liveness() -> LivenessResponse:
    return LivenessResponse(status="ok", service="livoraa-os-api")


@router.get(
    "/ready",
    response_model=ReadinessResponse,
    responses={503: {"model": ReadinessResponse}},
)
async def readiness(response: Response) -> ReadinessResponse:
    if await run_in_threadpool(check_database):
        return ReadinessResponse(status="ok", database="ok")
    response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return ReadinessResponse(status="unavailable", database="unavailable")
