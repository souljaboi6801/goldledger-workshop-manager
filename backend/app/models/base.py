"""Shared declarative base and column types, matching what Prisma created."""

from datetime import UTC, datetime
from typing import Annotated

from sqlalchemy import Double, Text, text
from sqlalchemy.dialects.postgresql import TIMESTAMP
from sqlalchemy.orm import DeclarativeBase, mapped_column

from app.ids import new_cuid


def utcnow() -> datetime:
    """Current UTC time as Prisma stored it: no timezone, millisecond precision."""
    now = datetime.now(UTC).replace(tzinfo=None)
    return now.replace(microsecond=now.microsecond // 1000 * 1000)


class Base(DeclarativeBase):
    type_annotation_map = {
        str: Text,
        float: Double,
        datetime: TIMESTAMP(precision=3),
    }


NOW = text("CURRENT_TIMESTAMP")
ZERO = text("0")
FALSE = text("false")

CuidPk = Annotated[str, mapped_column(primary_key=True, default=new_cuid)]
# Set once on insert.
CreatedAt = Annotated[datetime, mapped_column(default=utcnow, server_default=NOW)]
# No database default: Prisma's @updatedAt was filled in by the app.
UpdatedAt = Annotated[datetime, mapped_column(default=utcnow, onupdate=utcnow)]


# Tables that belong to a library (LangGraph's checkpoints, migration 0007), not to these models.
# Alembic must not offer to drop them.
LIBRARY_TABLES = frozenset(
    ("checkpoint_migrations", "checkpoints", "checkpoint_blobs", "checkpoint_writes")
)


def include_object(obj, name, type_, reflected, compare_to) -> bool:
    table = name if type_ == "table" else getattr(getattr(obj, "table", None), "name", None)
    return table not in LIBRARY_TABLES
