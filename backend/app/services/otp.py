"""Login codes: 10-minute expiry, single use, locked after 3 wrong attempts."""

import secrets
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.models import LoginOtp, TwoFactorSession
from app.models.base import utcnow
from app.security import CurrentUser

OTP_TTL = timedelta(minutes=10)
MAX_ATTEMPTS = 3


@dataclass(frozen=True)
class VerifyResult:
    ok: bool
    error: str | None = None
    attempts_remaining: int | None = None
    lockout: bool | None = None


def create_otp(db: Session, email: str) -> str:
    """Store a new code for this email, replacing any earlier one, and return it."""
    db.execute(
        delete(LoginOtp).where(
            or_(LoginOtp.expires_at < utcnow(), LoginOtp.used, LoginOtp.email == email)
        )
    )
    otp = str(100_000 + secrets.randbelow(900_000))
    db.add(LoginOtp(email=email, otp=otp, expires_at=utcnow() + OTP_TTL))
    db.commit()
    return otp


def verify_otp(db: Session, user: CurrentUser, otp: str) -> VerifyResult:
    """Check the code and, if it is right, mark this login session as 2FA-verified."""
    record = db.scalar(
        select(LoginOtp)
        .where(LoginOtp.email == user.email, ~LoginOtp.used, LoginOtp.expires_at > utcnow())
        .order_by(LoginOtp.created_at.desc(), LoginOtp.id.desc())
        .limit(1)
        # Guesses sent at the same time are counted one by one.
        .with_for_update()
    )
    if record is None:
        return VerifyResult(ok=False, error="Invalid or expired code")

    if not secrets.compare_digest(record.otp.encode(), otp.strip().encode()):
        record.attempts += 1
        locked = record.attempts >= MAX_ATTEMPTS
        record.used = locked
        remaining = MAX_ATTEMPTS - record.attempts
        db.commit()
        if locked:
            return VerifyResult(
                ok=False,
                error="Too many attempts. Please log in again.",
                attempts_remaining=0,
                lockout=True,
            )
        return VerifyResult(ok=False, error="Incorrect code", attempts_remaining=remaining)

    record.used = True
    db.merge(TwoFactorSession(session_id=user.session_id, user_id=user.user_id))
    db.commit()
    return VerifyResult(ok=True)
