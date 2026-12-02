"""INTEGRATION BOUNDARY: one-time-code delivery.

No SMS/WhatsApp provider is connected. To add one after approval, implement OtpSender and
return it from get_otp_sender for a new OTP_SENDER value.
"""

import logging
from typing import Protocol

from app.core.config import get_settings

logger = logging.getLogger("uvicorn.error")


class OtpSender(Protocol):
    def send(self, phone: str, code: str) -> None: ...


class ConsoleOtpSender:
    """Local development only (enforced by Settings)."""

    def send(self, phone: str, code: str) -> None:
        logger.warning("DEV ONLY login code for %s: %s", phone, code)


def get_otp_sender() -> OtpSender | None:
    return ConsoleOtpSender() if get_settings().otp_sender == "console" else None
