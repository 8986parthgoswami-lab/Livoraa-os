"""Booking vouchers (PDF) and the business contact details printed on them."""

import io
import uuid
from datetime import date, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pypdf import PdfReader
from pypdf.generic import ArrayObject
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Business, Property, Unit
from tests.integration.conftest import SignIn, Tenant, unique
from tests.integration.test_bookings import day, make
from tests.integration.test_money import pay

pytestmark = pytest.mark.integration

DETAILS = {
    "contact_phone": "7440355400",
    "contact_email": "Stay@Example.test",
    "website": "www.example.test",
    "instagram": "@sample.stays",
    "tagline": "Comfort • Trust • Memories",
    "locations_line": "Stays in Test City and beyond",
}


@pytest.fixture(autouse=True)
def uploads(tmp_path: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path))


def voucher(c: TestClient, booking_id: str, expect: int = 200, **params: Any) -> Any:
    res = c.get(f"/api/bookings/{booking_id}/voucher.pdf", params=params)
    assert res.status_code == expect, res.text
    return res


def text_of(res: Any) -> str:
    reader = PdfReader(io.BytesIO(res.content))
    assert len(reader.pages) == 1
    return " ".join(reader.pages[0].extract_text().split())


def fill_property(db: Session, t: Tenant, **values: Any) -> None:
    prop = db.get_one(Property, t.p1.id)
    for key, value in values.items():
        setattr(prop, key, value)
    db.commit()


# --- The voucher ----------------------------------------------------------------------------


def test_voucher_is_a_real_pdf_with_the_booking_details(
    a: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.owner)
    assert c.patch("/api/business", json=DETAILS).status_code == 200
    fill_property(
        db,
        a,
        address="1 Sample Road, Test City",
        map_link="https://maps.example.test/x",
        caretaker_name="Sample Caretaker",
        caretaker_phone="+919811111111",
        house_rules="No smoking indoors.",
    )
    b = make(c, a, 3, 5, guest_name="Asha Sample", guests_count=3, total_amount="7000")
    pay(c, b["id"], "4000")
    res = voucher(c, b["id"])
    assert res.content.startswith(b"%PDF-")
    assert res.headers["content-type"] == "application/pdf"
    assert res.headers["cache-control"] == "no-store"
    assert res.headers["content-disposition"] == (
        f'inline; filename="{a.business.name}-voucher-{b["reference"]}.pdf"'
    )
    text = text_of(res)
    for expected in (
        "Booking Voucher",
        "Asha Sample",
        b["reference"],
        "3 guests",
        "2 nights",
        "₹7,000",
        "₹4,000",
        "₹3,000",
        "CONFIRMED",
        "1 Sample Road, Test City",
        "Sample Caretaker · +91 98111 11111",
        "No smoking indoors.",
        "+91 74403 55400",
        "@sample.stays",
        "www.example.test",
        "stay@example.test",
        f"Thank you for choosing {a.business.name}!",
    ):
        assert expected in text, expected
    # The map link is a real, clickable link.
    annots = PdfReader(io.BytesIO(res.content)).pages[0]["/Annots"].get_object()
    assert isinstance(annots, ArrayObject)
    assert [x.get_object()["/A"]["/URI"] for x in annots] == ["https://maps.example.test/x"]


def test_voucher_is_always_made_from_the_current_booking(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    b = make(c, a, 3, 4, guest_name="First Name", total_amount="2500")
    assert "₹2,500" in text_of(voucher(c, b["id"]))
    assert c.patch(f"/api/bookings/{b['id']}", json={"guest_name": "Second Name"}).is_success
    pay(c, b["id"], "2500")
    text = text_of(voucher(c, b["id"]))
    assert "Second Name" in text and "First Name" not in text
    assert "Remaining ₹0" in text and "Amount paid ₹2,500" in text


def test_download_asks_the_browser_to_save(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    b = make(c, a, 3, 4)
    res = voucher(c, b["id"], download="true")
    assert res.headers["content-disposition"].startswith("attachment; filename=")


def test_missing_details_are_left_off_never_invented(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    b = make(c, a, 3, 4)  # no amount; no business or property details
    text = text_of(voucher(c, b["id"]))
    assert "To be confirmed" in text and "Remaining" not in text
    for absent in ("@", "STAY INFORMATION", "+91", "www", "1 night ·"):
        assert absent not in text, absent


def test_private_details_are_never_printed(a: Tenant, sign_in: SignIn, db: Session) -> None:
    secret_unit = unique("Unit")
    unit = db.get_one(Unit, a.unit1.id)
    unit.name = secret_unit
    db.commit()
    fill_property(db, a, checkin_instructions="Door code 918273")
    c = sign_in(a.owner)
    b = make(c, a, 3, 4, guest_phone="9876501234", notes="Internal note XYZ", total_amount="900")
    pay(c, b["id"], "300", kind="channel", deducted="100", party="Airbnb")
    text = text_of(voucher(c, b["id"]))
    for absent in (secret_unit, "918273", "98765", "Internal note", "Airbnb", "commission"):
        assert absent not in text, absent
    # OTA-collected money counts as paid by the guest (owner decision U-D5): 300 + 100 kept.
    assert "Amount paid ₹400" in text and "Remaining ₹500" in text


@pytest.mark.parametrize("action", ["cancel", "no-show"])
def test_cancelled_and_no_show_bookings_have_no_voucher(
    action: str, a: Tenant, sign_in: SignIn
) -> None:
    c = sign_in(a.owner)
    # make() counts days from 30 days ahead; a no-show needs a check-in that has come.
    b = make(c, a, -30, -29) if action == "no-show" else make(c, a, 3, 4)
    body: dict[str, Any] | None = {} if action == "cancel" else None
    assert c.post(f"/api/bookings/{b['id']}/{action}", json=body).is_success
    res = voucher(c, b["id"], expect=409)
    assert "no voucher" in res.json()["detail"]


def test_only_bookings_have_vouchers(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    res = c.post(
        "/api/blocks",
        json={
            "property_id": str(a.p1.id),
            "unit_id": str(a.unit1.id),
            "start_date": (date.today() + timedelta(days=9)).isoformat(),
            "end_date": (date.today() + timedelta(days=10)).isoformat(),
            "reason": "Painting",
        },
    )
    assert res.status_code == 201
    voucher(c, res.json()["id"], expect=404)
    voucher(c, str(uuid.uuid4()), expect=404)


def test_reception_can_share_vouchers_of_its_property_only(a: Tenant, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    mine = make(owner, a, 3, 4)
    other = owner.post(
        "/api/bookings",
        json={
            "property_id": str(a.p2.id),
            "unit_id": str(a.unit2.id),
            "start_date": (date.today() + timedelta(days=3)).isoformat(),
            "end_date": (date.today() + timedelta(days=4)).isoformat(),
            "guest_name": "Other Guest",
            "guests_count": 1,
            "source": "direct",
        },
    ).json()
    reception = sign_in(a.reception)
    voucher(reception, mine["id"])
    voucher(reception, other["id"], expect=404)
    voucher(sign_in(a.housekeeping), mine["id"], expect=403)


def test_signed_out_and_other_businesses_get_nothing(
    a: Tenant, b: Tenant, sign_in: SignIn, anon: TestClient
) -> None:
    booking = make(sign_in(a.owner), a, 3, 4, guest_name="Private Guest")
    assert voucher(anon, booking["id"], expect=401).content.find(b"Private") == -1
    assert b"Private" not in voucher(sign_in(b.owner), booking["id"], expect=404).content


def test_every_voucher_is_logged_without_guest_details(
    a: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.reception)
    b = make(sign_in(a.owner), a, 3, 4, guest_name="Logged Guest")
    voucher(c, b["id"])
    voucher(c, b["id"], download="true")
    rows = db.scalars(
        select(AuditLog).where(
            AuditLog.business_id == a.business.id, AuditLog.action == "voucher.generated"
        )
    ).all()
    assert len(rows) == 2
    assert {r.actor_user_id for r in rows} == {a.reception.id}
    assert all(r.details == {"reference": b["reference"]} for r in rows)
    # It shows in the booking's history, too.
    history = sign_in(a.owner).get(f"/api/bookings/{b['id']}/history").json()
    assert sum(h["action"] == "voucher.generated" for h in history) == 2


def test_property_logo_is_printed(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    picture = io.BytesIO()
    Image.new("RGBA", (400, 160), (47, 61, 44, 255)).save(picture, "PNG")
    res = c.post(
        f"/api/properties/{a.p1.id}/photos",
        params={"purpose": "logo"},
        content=picture.getvalue(),
    )
    assert res.status_code == 201, res.text
    b = make(c, a, 3, 4)
    page = PdfReader(io.BytesIO(voucher(c, b["id"]).content)).pages[0]
    assert len(page.images) == 1
    # Without the logo file the voucher is still made, with the business name instead.
    c.delete(f"/api/properties/{a.p1.id}/photos/{res.json()['id']}")
    assert a.business.name.upper()[:8] in text_of(voucher(c, b["id"]))


def test_long_and_hindi_names_do_not_break_the_voucher(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    for name in ("A" * 120, "राहुल शर्मा"):
        b = make(c, a, 3, 4, guest_name=name)
        assert voucher(c, b["id"]).content.startswith(b"%PDF-")
        assert c.post(f"/api/bookings/{b['id']}/cancel", json={}).is_success


# --- Vouchers list (Money) ------------------------------------------------------------------


def test_vouchers_list_search_and_filters(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    early = make(c, a, 2, 3, guest_name="Meera Early")
    late = make(c, a, 6, 7, guest_name="Kabir Late")
    gone = make(c, a, 9, 10, guest_name="Meera Cancelled")
    c.post(f"/api/bookings/{gone['id']}/cancel", json={})

    def found(**params: Any) -> list[str]:
        res = c.get("/api/bookings", params={"tab": "vouchers"} | params)
        assert res.status_code == 200, res.text
        return [row["id"] for row in res.json()["bookings"]]

    assert found(property_id=str(a.p1.id)) == [late["id"], early["id"]]  # newest first
    assert found(q="meera") == [early["id"]]  # cancelled ones never listed
    assert found(q=early["reference"]) == [early["id"]]
    assert found(checkin_from=day(6)) == [late["id"]]
    assert found(checkin_to=day(5)) == [early["id"]]
    assert found(checkin_from=day(2), checkin_to=day(6)) == [late["id"], early["id"]]
    assert found(property_id=str(a.p2.id)) == []


# --- Business details -----------------------------------------------------------------------


def test_owner_sets_and_clears_business_details(a: Tenant, sign_in: SignIn, db: Session) -> None:
    c = sign_in(a.owner)
    empty = c.get("/api/business").json()
    assert empty == {"name": a.business.name} | dict.fromkeys(DETAILS)
    saved = c.patch("/api/business", json=DETAILS).json()
    assert saved["contact_phone"] == "+917440355400"
    assert saved["contact_email"] == "stay@example.test"
    assert saved["instagram"] == "sample.stays"
    assert c.patch("/api/business", json={"website": None}).json()["website"] is None
    db.expire_all()
    assert db.get_one(Business, a.business.id).website is None
    log = db.scalars(
        select(AuditLog)
        .where(AuditLog.business_id == a.business.id, AuditLog.action == "business.updated")
        .order_by(AuditLog.id)
    ).all()
    assert len(log) == 2 and log[1].details == {"website": ["www.example.test", None]}
    # Nothing changed: nothing logged.
    c.patch("/api/business", json={"tagline": DETAILS["tagline"]})
    assert (
        db.scalar(
            select(AuditLog.id)
            .where(AuditLog.action == "business.updated")
            .order_by(AuditLog.id.desc())
        )
        == log[1].id
    )


@pytest.mark.parametrize(
    "body",
    [
        {"website": "javascript:alert(1)"},
        {"website": "not a site"},
        {"instagram": "has space"},
        {"instagram": "x" * 31},
        {"contact_phone": "12"},
        {"contact_email": "nope"},
        {"tagline": "x" * 81},
        {"locations_line": "bad‮line"},
        {"name": "Renamed"},
    ],
)
def test_bad_business_details_are_refused(body: dict[str, Any], a: Tenant, sign_in: SignIn) -> None:
    assert sign_in(a.owner).patch("/api/business", json=body).status_code == 422


def test_each_owner_sees_only_their_own_business(a: Tenant, b: Tenant, sign_in: SignIn) -> None:
    sign_in(b.owner).patch("/api/business", json={"tagline": "Other business tagline"})
    mine = sign_in(a.owner).get("/api/business").json()
    assert mine["name"] == a.business.name and mine["tagline"] is None
