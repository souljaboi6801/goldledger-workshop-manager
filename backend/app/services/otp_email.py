"""Emails the login code to the fixed admin inbox (ported from lib/sendOtpEmail.ts)."""

import logging
from html import escape

import resend
from resend.exceptions import ResendError

from app.config import get_settings

logger = logging.getLogger(__name__)


class OtpEmailError(Exception):
    """The code could not be emailed. The message is safe to show to the user."""


def send_otp_email(login_email: str, otp: str) -> None:
    """Send the code to ADMIN_2FA_EMAIL, never to the address that is logging in."""
    settings = get_settings()
    if not settings.admin_2fa_email:
        raise OtpEmailError("ADMIN_2FA_EMAIL is not configured")
    if not settings.resend_api_key:
        raise OtpEmailError("RESEND_API_KEY is not configured")

    shop = settings.shop_name
    resend.api_key = settings.resend_api_key.get_secret_value()
    try:
        resend.Emails.send(
            {
                "from": settings.resend_from or f"{shop} <onboarding@resend.dev>",
                "to": settings.admin_2fa_email,
                "subject": f"Login Verification Code — {otp}",
                "html": f"""
      <h2>{escape(shop)} — Login Alert</h2>
      <p>Someone is trying to log in with: <strong>{escape(login_email)}</strong></p>
      <p>Verification code:</p>
      <h1 style="font-size:48px;letter-spacing:8px;color:#2d6a9f">
        {otp}
      </h1>
      <p>This code expires in <strong>10 minutes</strong>.</p>
      <p>If you do not recognise this login attempt,
      ignore this email — they will not get in.</p>
      <p>{escape(shop)} Admin Panel</p>
    """,
            }
        )
    except ResendError as exc:
        logger.error("Resend refused the login email: %s", exc.error_type)
        raise OtpEmailError("Could not send verification code") from exc
