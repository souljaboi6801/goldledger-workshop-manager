"""The public demo: one click, no account.

A visitor gets a random pass from this API, not a Supabase login. With a shared Supabase user,
any visitor could change its password or sign everybody else out.
"""

import hashlib
import secrets
from datetime import datetime, timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import DemoSession
from app.models.base import utcnow
from app.services.demo_data import is_demo_database

TOKEN_PREFIX = "demo_"
SESSION_TTL = timedelta(hours=3)


def demo_is_on(db: Session) -> bool:
    """Never on a database with real data, whatever the settings say."""
    return get_settings().demo_enabled and is_demo_database(db.get_bind().engine.url)


def start_session(db: Session) -> tuple[str, datetime]:
    """A new pass and when it ends. Only its hash is stored."""
    now = utcnow()
    token = TOKEN_PREFIX + secrets.token_urlsafe(32)
    db.execute(delete(DemoSession).where(DemoSession.expires_at < now))
    db.add(DemoSession(session_id=hash_token(token), expires_at=now + SESSION_TTL))
    db.commit()
    return token, now + SESSION_TTL


def find_session(db: Session, token: str) -> DemoSession | None:
    if not demo_is_on(db):
        return None
    session = db.get(DemoSession, hash_token(token))
    return session if session and session.expires_at > utcnow() else None


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
