"""Small helpers shared by the routers."""

from typing import Any

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Base
from app.models.base import utcnow


def get_or_404[T: Base](db: Session, model: type[T], row_id: str, label: str) -> T:
    row = db.get(model, row_id)
    if row is None:
        raise HTTPException(404, f"{label} not found")
    return row


def commit_or_409(db: Session, conflicts: dict[str, str]) -> None:
    """Commit. A broken database constraint listed in `conflicts` becomes a 409 message."""
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        message = conflicts.get(exc.orig.diag.constraint_name)
        if message is None:
            raise
        raise HTTPException(409, message) from exc


def apply_changes(row: Base, changes: dict[str, Any]) -> None:
    for field, value in changes.items():
        setattr(row, field, value)
    # Like Prisma's @updatedAt: set even if the new values equal the old ones.
    row.updated_at = utcnow()
