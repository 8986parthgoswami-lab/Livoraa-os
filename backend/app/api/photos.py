"""Property photos, unit photos and the property logo."""

import logging
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import Context, Db, require
from app.api.properties import Editor, Viewer, log_change
from app.api.schemas import PhotoOut
from app.core.permissions import Capability
from app.models import Photo
from app.services.images import MAX_BYTES, BadImageError, clean_image
from app.services.scope import get_property, get_unit
from app.services.storage import get_storage

router = APIRouter(prefix="/api/properties/{property_id}/photos", tags=["photos"])
logger = logging.getLogger("uvicorn.error")

MAX_PHOTOS = 20
TOO_BIG = "Choose a picture smaller than 8 MB."
require_editor = require(Capability.PROPERTY_EDIT)
Uploader = Annotated[Context, Depends(require_editor)]


async def _read_upload(request: Request, _: Uploader) -> bytes:
    """The raw picture is the request body. Signed-in editors only; stops at the size limit."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_BYTES:
            raise HTTPException(413, TOO_BIG)
    return bytes(data)


Upload = Annotated[bytes, Depends(_read_upload)]


def _get_photo(
    db: Session, ctx: Context, property_id: uuid.UUID, photo_id: uuid.UUID, *, lock: bool = False
) -> Photo:
    prop = get_property(db, ctx, property_id)
    stmt = select(Photo).where(
        Photo.id == photo_id,
        Photo.property_id == prop.id,
        Photo.business_id == ctx.business_id,
    )
    photo = db.scalar(stmt.with_for_update() if lock else stmt)
    if photo is None:
        raise HTTPException(404, "Not found")
    return photo


def _discard(key: str) -> None:
    """Best effort: a leftover file is private and unreachable, so it must not fail a request."""
    try:
        get_storage().delete(key)
    except OSError:
        logger.warning("Could not delete stored file")


@router.get("", response_model=list[PhotoOut])
def list_photos(property_id: uuid.UUID, ctx: Viewer, db: Db) -> list[Photo]:
    prop = get_property(db, ctx, property_id)
    return list(
        db.scalars(
            select(Photo)
            .where(Photo.business_id == ctx.business_id, Photo.property_id == prop.id)
            .order_by(Photo.created_at, Photo.id)
        )
    )


@router.post("", response_model=PhotoOut, status_code=201)
def add_photo(
    property_id: uuid.UUID,
    ctx: Uploader,
    db: Db,
    data: Upload,
    unit_id: uuid.UUID | None = None,
    purpose: Literal["photo", "logo"] = "photo",
) -> Photo:
    """A unit photo when unit_id is given; otherwise a property photo or the property logo."""
    if purpose == "logo" and unit_id is not None:
        raise HTTPException(422, "A logo belongs to a property")
    # Cheap refusal before decoding; repeated under the lock below.
    get_property(db, ctx, property_id)
    if unit_id is not None:
        get_unit(db, ctx, property_id, unit_id)
    try:
        image = clean_image(data, keep_transparency=purpose == "logo")
    except BadImageError as exc:
        raise HTTPException(422, str(exc)) from exc

    prop = get_property(db, ctx, property_id, lock=True)
    existing = select(Photo).where(
        Photo.business_id == ctx.business_id,
        Photo.property_id == prop.id,
        Photo.purpose == purpose,
        Photo.unit_id.is_(None) if unit_id is None else Photo.unit_id == unit_id,
    )
    old_logo: str | None = None
    if purpose == "logo":
        previous = db.scalar(existing)
        if previous is not None:
            old_logo = previous.storage_key
            db.delete(previous)
            db.flush()
    elif (db.scalar(select(func.count()).select_from(existing.subquery())) or 0) >= MAX_PHOTOS:
        raise HTTPException(409, f"You can add up to {MAX_PHOTOS} photos. Delete one first.")

    extension = "png" if purpose == "logo" else "jpg"
    key = f"{ctx.business_id}/{uuid.uuid4()}.{extension}"
    photo = Photo(
        business_id=ctx.business_id,
        property_id=prop.id,
        unit_id=unit_id,
        purpose=purpose,
        storage_key=key,
        content_type="image/png" if purpose == "logo" else "image/jpeg",
    )
    db.add(photo)
    db.flush()
    log_change(
        db,
        ctx,
        "photo.added",
        "photo",
        photo.id,
        {
            "property_id": str(prop.id),
            "unit_id": str(unit_id) if unit_id else None,
            "purpose": purpose,
            "replaced": old_logo is not None,
        },
    )
    get_storage().save(key, image)
    try:
        db.commit()
    except Exception:
        _discard(key)
        raise
    if old_logo:
        _discard(old_logo)
    return photo


@router.get("/{photo_id}")
def read_photo(property_id: uuid.UUID, photo_id: uuid.UUID, ctx: Viewer, db: Db) -> Response:
    photo = _get_photo(db, ctx, property_id, photo_id)
    data = get_storage().load(photo.storage_key)
    if data is None:
        raise HTTPException(404, "Not found")
    return Response(
        data,
        media_type=photo.content_type,
        headers={"Cache-Control": "private, max-age=300", "Vary": "Cookie"},
    )


@router.delete("/{photo_id}", status_code=204)
def delete_photo(property_id: uuid.UUID, photo_id: uuid.UUID, ctx: Editor, db: Db) -> None:
    photo = _get_photo(db, ctx, property_id, photo_id, lock=True)
    key = photo.storage_key
    db.delete(photo)
    log_change(
        db,
        ctx,
        "photo.deleted",
        "photo",
        photo_id,
        {
            "property_id": str(property_id),
            "unit_id": str(photo.unit_id) if photo.unit_id else None,
            "purpose": photo.purpose,
        },
    )
    db.commit()
    _discard(key)
