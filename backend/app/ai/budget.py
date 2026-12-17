"""One daily spending cap for every AI call in the shop.

Each model reply reports its tokens. They are priced at the AI_PRICE_* settings and added to
today's total, kept in rate_limits (several server instances run at once). Once the total reaches
AI_DAILY_BUDGET_USD, AI requests are refused until the next day in the shop.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime

from fastapi import HTTPException, status
from langchain_core.messages import AIMessage
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.ai.shop import day_start, today
from app.config import get_settings
from app.models import RateLimit

SPENT_KEY = "ai-spend"
OVER_BUDGET = "The AI features have reached today's limit. They work again tomorrow."
# Kept in whole millionths of a dollar: rate_limits counts in integers.
_MICRO = 1_000_000


@dataclass
class Usage:
    input_tokens: int = 0
    output_tokens: int = 0
    transcriptions: int = 0

    @property
    def cost_usd(self) -> float:
        settings = get_settings()
        return (
            self.input_tokens * settings.ai_price_input_per_million
            + self.output_tokens * settings.ai_price_output_per_million
        ) / _MICRO + self.transcriptions * settings.ai_price_per_transcription


_usage: ContextVar[Usage | None] = ContextVar("ai_usage", default=None)


@contextmanager
def tracking() -> Iterator[Usage]:
    """Collect the tokens of every model reply inside this block."""
    usage = Usage()
    token = _usage.set(usage)
    try:
        yield usage
    finally:
        _usage.reset(token)


def record(message: AIMessage) -> None:
    usage = _usage.get()
    meta = getattr(message, "usage_metadata", None) or {}
    if usage is not None:
        usage.input_tokens += int(meta.get("input_tokens", 0))
        usage.output_tokens += int(meta.get("output_tokens", 0))


def record_transcription() -> None:
    usage = _usage.get()
    if usage is not None:
        usage.transcriptions += 1


def _window() -> datetime:
    return day_start(today())


def spent_today(db: Session) -> float:
    micro = db.scalar(
        select(RateLimit.count).where(
            RateLimit.key == SPENT_KEY, RateLimit.window_start == _window()
        )
    )
    return (micro or 0) / _MICRO


def check_budget(db: Session) -> None:
    if spent_today(db) >= get_settings().ai_daily_budget_usd:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, OVER_BUDGET)


def charge(db: Session, usage: Usage) -> None:
    """Add this request's cost to today's total. Commits at once."""
    micro = round(usage.cost_usd * _MICRO)
    if micro <= 0:
        return
    db.execute(
        insert(RateLimit)
        .values(key=SPENT_KEY, window_start=_window(), count=micro)
        .on_conflict_do_update(
            index_elements=[RateLimit.key, RateLimit.window_start],
            set_={"count": RateLimit.count + micro},
        )
    )
    db.commit()
