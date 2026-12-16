"""Jobs that GitHub Actions starts on a schedule. There is no login: the caller sends a secret."""

import hmac
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.services.demo_data import NotTheDemoDatabase, replace_demo_data

logger = logging.getLogger(__name__)

MIN_SECRET_LENGTH = 32


def require_cron_secret(x_cron_secret: Annotated[str, Header()] = "") -> None:
    """Closed when CRON_SECRET is missing or short enough to guess."""
    secret = get_settings().cron_secret
    expected = secret.get_secret_value() if secret else ""
    same = hmac.compare_digest(x_cron_secret.encode(), expected.encode())
    if len(expected) < MIN_SECRET_LENGTH or not same:
        raise HTTPException(401, "Unauthorized")


router = APIRouter(prefix="/jobs", tags=["jobs"], dependencies=[Depends(require_cron_secret)])


@router.post("/reset-demo")
def reset_demo(db: Annotated[Session, Depends(get_db)]) -> dict[str, int]:
    """Throw away what visitors changed and fill the demo shop again. Safe to repeat."""
    try:
        counts = replace_demo_data(db)
    except NotTheDemoDatabase as error:
        raise HTTPException(409, str(error)) from error
    logger.info("Demo shop reset: %s", counts)
    return counts
