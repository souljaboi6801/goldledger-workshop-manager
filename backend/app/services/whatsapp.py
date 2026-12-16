"""Sends WhatsApp messages through the Twilio sandbox, to allowed numbers only.

This is a demo: the customers are invented, but their phone numbers could belong to someone.
So a message goes out only if the number is in WHATSAPP_ALLOWED_NUMBERS.
"""

import logging
import re
from functools import lru_cache
from typing import Literal

import requests
from twilio.base.exceptions import TwilioException
from twilio.http.http_client import TwilioHttpClient
from twilio.rest import Client

from app.config import get_settings

logger = logging.getLogger(__name__)

# skipped: the customer has no phone. blocked: the number is not allowed. none: nothing to send.
# demo: a demo visitor, who never sends anything.
WhatsAppResult = Literal["sent", "failed", "skipped", "blocked", "none", "demo"]

SANDBOX_SENDER = "14155238886"
TIMEOUT_SECONDS = 10
# WhatsApp refuses longer messages.
MAX_LENGTH = 1600


def normalize_phone(phone: str | None) -> str | None:
    """Digits with country code. 10 digits are an Indian number, also if they start with 91."""
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) == 10:
        return f"91{digits}"
    return digits if 11 <= len(digits) <= 15 else None


def is_allowed(phone: str | None) -> bool:
    number = normalize_phone(phone)
    allowed = get_settings().whatsapp_allowed_numbers.split(",")
    return number is not None and number in {normalize_phone(entry) for entry in allowed}


def send(phone: str | None, body: str) -> WhatsAppResult:
    """Never raises for a Twilio or network problem.

    "sent" means that Twilio accepted the message, not that it has arrived.
    """
    if not phone:
        return "skipped"
    if not is_allowed(phone):
        return "blocked"
    if len(body) > MAX_LENGTH:
        logger.error("WhatsApp message too long: %d characters", len(body))
        return "failed"
    try:
        _deliver(f"whatsapp:+{normalize_phone(phone)}", body)
    except (TwilioException, requests.RequestException) as exc:
        # The text of the error can contain the phone number.
        logger.error("WhatsApp not sent: %s %s", type(exc).__name__, getattr(exc, "code", ""))
        return "failed"
    return "sent"


def _deliver(to: str, body: str) -> None:
    sender = get_settings().twilio_whatsapp_from
    if normalize_phone(sender) != SANDBOX_SENDER:
        raise TwilioException("TWILIO_WHATSAPP_FROM is not the Twilio sandbox number")
    _client().messages.create(to=to, from_=f"whatsapp:+{SANDBOX_SENDER}", body=body)


@lru_cache
def _client() -> Client:
    settings = get_settings()
    token = settings.twilio_auth_token
    return Client(
        settings.twilio_account_sid,
        token.get_secret_value() if token else None,
        http_client=TwilioHttpClient(timeout=TIMEOUT_SECONDS),
    )
