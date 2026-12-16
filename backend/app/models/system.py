"""Activity log and login codes."""

from datetime import datetime
from typing import Any

from sqlalchemy import Index, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import FALSE, NOW, ZERO, Base, CreatedAt, CuidPk, utcnow


class ActivityLog(Base):
    __tablename__ = "activity_logs"

    id: Mapped[CuidPk]
    action: Mapped[str]
    entity_type: Mapped[str]
    entity_id: Mapped[str]
    description: Mapped[str | None]
    # "metadata" is reserved on SQLAlchemy models, so only the attribute is renamed.
    # none_as_null: Python None is stored as SQL NULL, not as the JSON value null.
    metadata_: Mapped[dict[str, Any] | None] = mapped_column("metadata", JSONB(none_as_null=True))
    created_at: Mapped[CreatedAt]


class LoginOtp(Base):
    """The one table with camelCase table and column names."""

    __tablename__ = "LoginOtp"
    __table_args__ = (Index("LoginOtp_email_idx", "email"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str]
    otp: Mapped[str]
    expires_at: Mapped[datetime] = mapped_column("expiresAt")
    used: Mapped[bool] = mapped_column(server_default=FALSE)
    attempts: Mapped[int] = mapped_column(server_default=ZERO)
    created_at: Mapped[datetime] = mapped_column("createdAt", default=utcnow, server_default=NOW)


class TwoFactorSession(Base):
    """A Supabase login session that has passed 2FA. No row means not verified."""

    __tablename__ = "two_factor_sessions"

    session_id: Mapped[str] = mapped_column(primary_key=True)
    user_id: Mapped[str]
    verified_at: Mapped[CreatedAt]


class DemoSession(Base):
    """A visit to the public demo. It has no 2FA, so it only counts until `expires_at`."""

    __tablename__ = "demo_sessions"

    session_id: Mapped[str] = mapped_column(primary_key=True)
    created_at: Mapped[CreatedAt]
    expires_at: Mapped[datetime]


class RateLimit(Base):
    """How often something happened in one time window. `key` never holds a plain address."""

    __tablename__ = "rate_limits"

    key: Mapped[str] = mapped_column(primary_key=True)
    window_start: Mapped[datetime] = mapped_column(primary_key=True)
    count: Mapped[int] = mapped_column(server_default=text("1"))
