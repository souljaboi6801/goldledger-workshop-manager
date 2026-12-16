"""Counts attempts in Postgres, because several server instances run at the same time."""

import hashlib
import hmac
from datetime import datetime, timedelta
from ipaddress import ip_address, ip_network

from fastapi import HTTPException, Request
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import RateLimit
from app.models.base import utcnow

_EPOCH = datetime(2026, 1, 1)
_KEEP = timedelta(days=2)


def check_limit(db: Session, action: str, who: str, *, limit: int, window: timedelta) -> None:
    """Count one attempt, and answer 429 if there were more than `limit` in this window.

    Commits at once, so an attempt still counts if the request fails later.
    """
    now = utcnow()
    start = _EPOCH + (now - _EPOCH) // window * window
    count = db.scalar(
        insert(RateLimit)
        .values(key=f"{action}:{_hash(who)}", window_start=start)
        .on_conflict_do_update(
            index_elements=[RateLimit.key, RateLimit.window_start],
            set_={"count": RateLimit.count + 1},
        )
        .returning(RateLimit.count)
    )
    if count == 1:
        db.execute(delete(RateLimit).where(RateLimit.window_start < now - _KEEP))
    db.commit()
    if count > limit:
        wait = int((start + window - now).total_seconds()) + 1
        minutes = -(-wait // 60)
        raise HTTPException(
            429,
            f"Too many attempts. Please try again in {minutes} minute{'s' if minutes > 1 else ''}.",
            headers={"Retry-After": str(wait)},
        )


def client_ip(request: Request) -> str:
    """The visitor's address. Only Vercel's own header is trusted: visitors can fake the others."""
    on_vercel = get_settings().vercel
    address = request.headers.get("x-vercel-forwarded-for", "") if on_vercel else ""
    address = address.split(",")[0].strip() or (request.client.host if request.client else "")
    try:
        # One home connection has a whole /64 of IPv6 addresses.
        if ip_address(address).version == 6:
            return str(ip_network(f"{address}/64", strict=False))
    except ValueError:
        pass
    return address


def _hash(who: str) -> str:
    """Addresses and emails are not stored. Keyed, or an IP could be found by trying them all."""
    secret = get_settings().database_url.get_secret_value().encode()
    return hmac.new(secret, who.encode(), hashlib.sha256).hexdigest()[:32]
