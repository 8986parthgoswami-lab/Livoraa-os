"""Booking voucher: a one-page A4 PDF made from the booking's current details every time.

Nothing is stored, so a voucher can never be out of date. The layout follows the owner's Livoraa
Stays template (docs/refrence/), drawn with ReportLab and bundled OFL fonts (app/assets/fonts).

Only facts that exist are printed: an empty business or property detail is left off, never
replaced by an example. Internal notes, the guest's phone, commissions and the unit's internal
name or number are never printed. Check-in instructions are left off too: they can hold door codes
or Wi-Fi passwords, and a voucher is shared days before arrival (PRD 5.1 sends them at check-in).
"""

import io
import logging
from dataclasses import dataclass
from datetime import date, time
from decimal import Decimal
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib.colors import Color, HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import Flowable, Frame, KeepInFrame, Paragraph
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Business, CalendarEntry, EntryStatus, Photo, Property, Unit, UnitKind
from app.services.bookings import local_today, reference
from app.services.money import figures_for
from app.services.storage import get_storage

logger = logging.getLogger("uvicorn.error")

FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
for _name, _file in (
    ("Sans", "Inter-Regular.ttf"),
    ("Sans-Bold", "Inter-SemiBold.ttf"),
    ("Serif", "CormorantGaramond-Medium.ttf"),
    ("Serif-Bold", "CormorantGaramond-SemiBold.ttf"),
):
    pdfmetrics.registerFont(TTFont(_name, str(FONTS / _file)))

IVORY = HexColor("#F8F5EE")
GREEN = HexColor("#2F3D2C")
OLIVE = HexColor("#A9B394")
LINE = HexColor("#DDD6C6")
INK = HexColor("#2A2A26")
MUTED = HexColor("#66655E")
CARD = HexColor("#FBF9F4")

STATUS_LABEL = {
    EntryStatus.CONFIRMED.value: "Confirmed",
    EntryStatus.CHECKED_IN.value: "Checked in",
    EntryStatus.CHECKED_OUT.value: "Stay completed",
}
STAY_LABEL = {UnitKind.ROOM.value: "Room", UnitKind.APARTMENT_SUITE.value: "Apartment / suite"}


class NoVoucherError(Exception):
    """The booking is cancelled or a no-show, so there is no stay to confirm."""


@dataclass(frozen=True)
class VoucherData:
    business_name: str
    tagline: str | None
    contact_phone: str | None
    contact_email: str | None
    website: str | None
    instagram: str | None
    locations_line: str | None
    logo: bytes | None
    reference: str
    status: str
    guest_name: str
    guests: int | None
    property_name: str
    stay_label: str
    address: str | None
    map_link: str | None
    check_in: date
    check_out: date
    checkin_time: time | None
    checkout_time: time | None
    caretaker_name: str | None
    caretaker_phone: str | None
    house_rules: str | None
    total: Decimal | None
    paid: Decimal
    balance: Decimal | None
    issued_on: date

    @property
    def nights(self) -> int:
        return (self.check_out - self.check_in).days


def _logo(db: Session, prop: Property) -> bytes | None:
    key = db.scalar(
        select(Photo.storage_key).where(
            Photo.business_id == prop.business_id,
            Photo.property_id == prop.id,
            Photo.purpose == "logo",
        )
    )
    if key is None:
        return None
    try:
        return get_storage().load(key)
    except (OSError, ValueError):
        # A missing logo file must not stop the voucher; the business name is printed instead.
        logger.warning("Voucher: property logo could not be read")
        return None


def voucher_data(db: Session, entry: CalendarEntry) -> VoucherData:
    """Everything the voucher prints, read now. The caller has already checked access."""
    if entry.status not in STATUS_LABEL:
        raise NoVoucherError
    prop = db.get(Property, entry.property_id)
    unit = db.get(Unit, entry.unit_id)
    business = db.get(Business, entry.business_id)
    assert prop is not None and unit is not None and business is not None  # noqa: S101 (FKs)
    figures = figures_for(db, [entry])[entry.id]
    return VoucherData(
        business_name=business.name,
        tagline=business.tagline,
        contact_phone=business.contact_phone,
        contact_email=business.contact_email,
        website=business.website,
        instagram=business.instagram,
        locations_line=business.locations_line,
        logo=_logo(db, prop),
        reference=reference(entry) or "",
        status=STATUS_LABEL[entry.status],
        guest_name=entry.guest_name or "Guest",
        guests=entry.guests_count,
        property_name=prop.name,
        stay_label=STAY_LABEL.get(unit.kind, "Stay"),
        address=prop.address,
        map_link=prop.map_link,
        check_in=entry.start_date,
        check_out=entry.end_date,
        checkin_time=prop.checkin_time,
        checkout_time=prop.checkout_time,
        caretaker_name=prop.caretaker_name,
        caretaker_phone=prop.caretaker_phone,
        house_rules=prop.house_rules,
        total=figures.total,
        paid=figures.gross,
        balance=figures.balance,
        issued_on=local_today(prop),
    )


# --- Formatting -------------------------------------------------------------------------------


def inr(value: Decimal) -> str:
    """Indian digit grouping: ₹12,34,567, with paise only when there are some (₹750.50)."""
    value = value.quantize(Decimal("0.01"))
    sign = "-" if value < 0 else ""
    whole, paise = divmod(abs(value), 1)
    digits = str(int(whole))
    head, tail = digits[:-3], digits[-3:]
    groups: list[str] = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    text = ",".join([*groups, tail])
    if paise:
        text += f".{int(paise * 100):02d}"
    return f"{sign}₹{text}"


def phone(value: str) -> str:
    """+917440355400 -> +91 74403 55400; other numbers as stored."""
    if value.startswith("+91") and len(value) == 13:
        return f"+91 {value[3:8]} {value[8:]}"
    return value


def long_day(day: date) -> str:
    return f"{day.strftime('%a')}, {day.day} {day.strftime('%B %Y')}"


def clock(value: time) -> str:
    return f"{value.hour % 12 or 12}:{value.minute:02d} {'AM' if value.hour < 12 else 'PM'}"


def nights_text(n: int) -> str:
    return f"{n} night" if n == 1 else f"{n} nights"


def guests_text(n: int) -> str:
    return f"{n} guest" if n == 1 else f"{n} guests"


def file_name(data: VoucherData) -> str:
    """ASCII only, so every browser and phone keeps it: "Livoraa-Stays-voucher-LV-1042.pdf"."""
    kept = "".join(c for c in data.business_name if (c.isascii() and c.isalnum()) or c in " -")
    brand = "-".join(kept.split())
    return f"{brand or 'Booking'}-voucher-{data.reference}.pdf"


# --- Drawing ----------------------------------------------------------------------------------

W, H = A4
M = 42  # page margin


def _spaced(
    c: Canvas,
    x: float,
    y: float,
    text: str,
    font: str,
    size: float,
    space: float,
    color: Color = MUTED,
    align: str = "left",
) -> None:
    width = pdfmetrics.stringWidth(text, font, size) + space * max(len(text) - 1, 0)
    if align == "center":
        x -= width / 2
    elif align == "right":
        x -= width
    t = c.beginText(x, y)
    t.setFont(font, size)
    t.setCharSpace(space)
    t.setFillColor(color)
    t.textOut(text)
    # Character spacing is part of the PDF text state and would carry on into later text.
    t.setCharSpace(0)
    c.drawText(t)


def _fit(text: str, font: str, size: float, width: float, smallest: float) -> tuple[str, float]:
    """Shrink to fit; past the smallest size, shorten with an ellipsis."""
    while size > smallest and pdfmetrics.stringWidth(text, font, size) > width:
        size -= 0.5
    if pdfmetrics.stringWidth(text, font, size) > width:
        while text and pdfmetrics.stringWidth(text + "…", font, size) > width:
            text = text[:-1]
        text = text.rstrip() + "…"
    return text, size


def _header(c: Canvas, d: VoucherData) -> None:
    top = H - M
    drew_logo = False
    if d.logo:
        try:
            image = ImageReader(io.BytesIO(d.logo))
            c.drawImage(
                image,
                M,
                top - 64,
                width=150,
                height=64,
                preserveAspectRatio=True,
                anchor="w",
                mask="auto",
            )
            drew_logo = True
        except Exception:  # a damaged picture falls back to the business name
            logger.warning("Voucher: property logo could not be drawn")
    if not drew_logo:
        name, size = _fit(d.business_name.upper(), "Serif-Bold", 30, 330, 16)
        _spaced(c, M, top - 34, name, "Serif-Bold", size, 2.5, GREEN)
    if d.tagline:
        _spaced(c, M, top - (82 if drew_logo else 56), d.tagline.upper(), "Sans", 7, 2.2)
    # Title
    c.setFillColor(GREEN)
    c.setFont("Serif-Bold", 44)
    c.drawString(M, top - 128, "Booking Voucher")
    c.setStrokeColor(LINE)
    c.setLineWidth(0.7)
    c.line(M, top - 150, W - M, top - 150)
    _spaced(c, M, top - 166, f"BOOKING REFERENCE  {d.reference}", "Sans-Bold", 8, 1.6, INK)
    issued = f"ISSUED {d.issued_on.day} {d.issued_on.strftime('%b %Y').upper()}"
    _spaced(c, W - M, top - 166, issued, "Sans", 7.5, 1.4, MUTED, "right")


def _details(c: Canvas, d: VoucherData, top: float) -> float:
    x, width, row = M, 250, 50
    when_in = long_day(d.check_in)
    if d.checkin_time:
        when_in += f" · from {clock(d.checkin_time)}"
    when_out = long_day(d.check_out)
    if d.checkout_time:
        when_out += f" · by {clock(d.checkout_time)}"
    rows = [
        # The serif's old-style numerals read badly in dates, so values use the sans.
        ("GUEST NAME", d.guest_name, "Serif-Bold", 19),
        ("NUMBER OF GUESTS", guests_text(d.guests) if d.guests else None, "Sans-Bold", 11.5),
        ("CHECK-IN", when_in, "Sans-Bold", 11.5),
        ("CHECK-OUT", when_out, "Sans-Bold", 11.5),
        ("STAY", f"{d.stay_label} · {d.property_name}", "Sans-Bold", 11.5),
        ("DURATION", nights_text(d.nights), "Sans-Bold", 11.5),
    ]
    y = top
    for label, value, font, size in rows:
        if value is None:
            continue
        _spaced(c, x, y, label, "Sans", 7, 1.8)
        text, fitted = _fit(value, font, size, width, 8)
        c.setFillColor(INK)
        c.setFont(font, fitted)
        c.drawString(x, y - 19, text)
        c.setStrokeColor(LINE)
        c.line(x, y - 30, x + width, y - 30)
        y -= row
    return y


def _payment(c: Canvas, d: VoucherData, top: float) -> float:
    x, width = 318, W - M - 318
    rows: list[tuple[str, str]] = [
        ("Total amount", inr(d.total) if d.total is not None else "To be confirmed"),
        ("Amount paid", inr(d.paid)),
    ]
    if d.balance is not None:
        rows.append(("Remaining", inr(max(d.balance, Decimal(0)))))
    height = 44 + 46 * len(rows) + 74
    bottom = top - height
    c.setFillColor(CARD)
    c.setStrokeColor(LINE)
    c.roundRect(x, bottom, width, height, 10, stroke=1, fill=1)
    c.setFillColor(GREEN)
    c.roundRect(x + 8, top - 38, width - 16, 30, 6, stroke=0, fill=1)
    _spaced(c, x + width / 2, top - 27, "PAYMENT DETAILS", "Sans-Bold", 8, 2.4, white, "center")
    y = top - 72
    for i, (label, value) in enumerate(rows):
        c.setFillColor(INK)
        c.setFont("Sans", 10)
        c.drawString(x + 20, y, label)
        c.setFont("Sans-Bold", 15)
        c.drawRightString(x + width - 20, y - 1, value)
        if i < len(rows) - 1:
            c.setStrokeColor(LINE)
            c.setDash(2, 2)
            c.line(x + 20, y - 18, x + width - 20, y - 18)
            c.setDash()
        y -= 46
    # Status
    c.setFillColor(OLIVE)
    c.roundRect(x + 12, bottom + 12, width - 24, 54, 8, stroke=0, fill=1)
    _spaced(c, x + 28, bottom + 46, "BOOKING STATUS", "Sans", 7, 1.8, GREEN)
    _spaced(c, x + 28, bottom + 24, d.status.upper(), "Serif-Bold", 17, 1.6, GREEN)
    return bottom


def _thanks(c: Canvas, d: VoucherData, top: float) -> None:
    centre = 318 + (W - M - 318) / 2
    line, size = _fit(f"Thank you for choosing {d.business_name}!", "Serif", 16, W - M - 318, 10)
    c.setFillColor(GREEN)
    c.setFont("Serif", size)
    c.drawCentredString(centre, top - 26, line)
    closing = "WE LOOK FORWARD TO HOSTING YOU"
    _spaced(c, centre, top - 44, closing, "Sans", 6.5, 1.8, MUTED, "center")


def _information(c: Canvas, d: VoucherData, top: float, bottom: float) -> None:
    label = ParagraphStyle(
        "label", fontName="Sans-Bold", fontSize=7, leading=10, textColor=MUTED, spaceBefore=6
    )
    body = ParagraphStyle("body", fontName="Sans", fontSize=9, leading=12.5, textColor=INK)
    story: list[Flowable] = []

    def add(heading: str, text: str) -> None:
        story.append(Paragraph(escape(heading).upper(), label))
        story.append(Paragraph(text, body))

    if d.address:
        add("Address", escape(d.address).replace("\n", "<br/>"))
    if d.map_link:
        add(
            "Map",
            f'<link href="{escape(d.map_link, {chr(34): "&quot;"})}" color="#2F3D2C">'
            "<u>Open the location in Maps</u></link>",
        )
    times = []
    if d.checkin_time:
        times.append(f"Check-in from {clock(d.checkin_time)}")
    if d.checkout_time:
        times.append(f"Check-out by {clock(d.checkout_time)}")
    if times:
        add("Timings", " · ".join(times))
    if d.caretaker_name or d.caretaker_phone:
        number = phone(d.caretaker_phone) if d.caretaker_phone else None
        contact = " · ".join(v for v in (d.caretaker_name, number) if v)
        add("Your contact at the property", escape(contact))
    if d.house_rules:
        add("House rules", escape(d.house_rules).replace("\n", "<br/>"))
    if not story:
        return
    c.setStrokeColor(LINE)
    c.line(M, top, W - M, top)
    _spaced(c, M, top - 16, "STAY INFORMATION", "Sans-Bold", 8, 2, GREEN)
    frame = Frame(
        M,
        bottom,
        W - 2 * M,
        top - 24 - bottom,
        leftPadding=0,
        rightPadding=0,
        topPadding=0,
        bottomPadding=0,
        showBoundary=0,
    )
    frame.addFromList([KeepInFrame(W - 2 * M, top - 24 - bottom, story, mode="shrink")], c)


def _footer(c: Canvas, d: VoucherData) -> None:
    items = [
        d.contact_phone and phone(d.contact_phone),
        f"@{d.instagram}" if d.instagram else None,
        d.website,
        d.contact_email,
    ]
    shown = [i for i in items if i]
    c.setStrokeColor(LINE)
    c.line(M, 92, W - M, 92)
    if shown:
        line, size = _fit("   |   ".join(shown), "Sans", 9.5, W - 2 * M, 7)
        c.setFillColor(GREEN)
        c.setFont("Sans", size)
        c.drawCentredString(W / 2, 72, line)
    if d.locations_line:
        line, size = _fit(d.locations_line.upper(), "Sans", 7, W - 2 * M - 40, 5.5)
        _spaced(c, W / 2, 54, line, "Sans", size, 1.8, MUTED, "center")
    _spaced(
        c,
        W / 2,
        30,
        "THIS VOUCHER SHOWS THE BOOKING'S DETAILS ON THE DAY IT WAS ISSUED",
        "Sans",
        5.5,
        1.2,
        MUTED,
        "center",
    )


def render(d: VoucherData) -> bytes:
    buffer = io.BytesIO()
    c = Canvas(buffer, pagesize=A4, invariant=True, pageCompression=1)
    c.setTitle(f"Booking voucher {d.reference}")
    c.setAuthor(d.business_name)
    c.setCreator("LIVORAA OS")
    c.setFillColor(IVORY)
    c.rect(0, 0, W, H, stroke=0, fill=1)
    _header(c, d)
    top = H - M - 200
    left_end = _details(c, d, top)
    box_end = _payment(c, d, top + 8)
    _thanks(c, d, box_end - 6)
    _information(c, d, min(left_end, box_end - 60) - 4, 104)
    _footer(c, d)
    c.showPage()
    c.save()
    return buffer.getvalue()
