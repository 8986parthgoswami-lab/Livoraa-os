"""Booking documents. Today: the booking voucher PDF, made fresh from the booking on every request.

Access is exactly that of the booking itself: signed in, a role that may view bookings (owner,
manager, reception; never housekeeping), and a property the person may open. Anything else is a
404, so the existence of a booking is not revealed. The PDF is never cached (no-store) and never
reachable by a public link.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from app.api.deps import Context, Db, require
from app.core.permissions import Capability
from app.models import EntryKind
from app.services import audit
from app.services.bookings import get_entry
from app.services.voucher import NoVoucherError, file_name, render, voucher_data

router = APIRouter(prefix="/api", tags=["documents"])

Viewer = Annotated[Context, Depends(require(Capability.BOOKING_VIEW))]


@router.get("/bookings/{entry_id}/voucher.pdf")
def booking_voucher(
    entry_id: uuid.UUID,
    ctx: Viewer,
    db: Db,
    download: Annotated[bool, Query()] = False,
) -> Response:
    entry = get_entry(db, ctx, entry_id, EntryKind.BOOKING)
    try:
        data = voucher_data(db, entry)
    except NoVoucherError:
        raise HTTPException(
            409, "This booking was cancelled or marked as a no-show, so it has no voucher."
        ) from None
    pdf = render(data)
    audit.record(
        db,
        business_id=ctx.business_id,
        actor_user_id=ctx.user.id,
        action="voucher.generated",
        entity_type="booking",
        entity_id=entry.id,
        ip=ctx.ip,
        details={"reference": data.reference},
    )
    db.commit()
    disposition = "attachment" if download else "inline"
    return Response(
        pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'{disposition}; filename="{file_name(data)}"',
            "Cache-Control": "no-store",
            "Vary": "Cookie",
        },
    )
