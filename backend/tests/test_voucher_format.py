"""Voucher formatting, without a database."""

from datetime import date, time
from decimal import Decimal

import pytest

from app.services.voucher import clock, inr, long_day, nights_text, phone


@pytest.mark.parametrize(
    ("value", "text"),
    [
        ("0", "₹0"),
        ("750", "₹750"),
        ("750.5", "₹750.50"),
        ("3500", "₹3,500"),
        ("100000", "₹1,00,000"),
        ("1234567.05", "₹12,34,567.05"),
        ("10000000", "₹1,00,00,000"),
        ("-2500", "-₹2,500"),
    ],
)
def test_indian_rupees(value: str, text: str) -> None:
    assert inr(Decimal(value)) == text


def test_phone_dates_and_times() -> None:
    assert phone("+917440355400") == "+91 74403 55400"
    assert phone("+14155550100") == "+14155550100"
    assert long_day(date(2026, 9, 22)) == "Tue, 22 September 2026"
    assert [clock(time(h, m)) for h, m in ((0, 5), (11, 0), (12, 0), (13, 30))] == [
        "12:05 AM",
        "11:00 AM",
        "12:00 PM",
        "1:30 PM",
    ]
    assert (nights_text(1), nights_text(2)) == ("1 night", "2 nights")
