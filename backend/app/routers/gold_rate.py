"""Market gold rates and the 30-day trend. The shop's own rates are in rates.py."""

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import GoldRate, GoldRateHistory
from app.models.base import utcnow
from app.routers.rates import save_rates
from app.schemas.common import DataResponse
from app.schemas.gold_rate import HistoryPoint, LiveRatesOut, RatesUpdated
from app.services.gold_rate import SOURCE, GoldRateError, fetch_live_rates, karat_rates

router = APIRouter(prefix="/gold-rate", tags=["gold rate"])
Db = Annotated[Session, Depends(get_db)]


@router.get("/scrape", response_model=LiveRatesOut, response_model_exclude_unset=True)
def live_rates(db: Db):
    """Rates to pre-fill the form. Nothing is saved. Without a source: the last saved rate."""
    try:
        live = fetch_live_rates()
    except GoldRateError as exc:
        last = db.scalar(
            select(GoldRate)
            .where(GoldRate.karat == "24K")
            .order_by(GoldRate.updated_at.desc(), GoldRate.id)
            .limit(1)
        )
        if last is None:
            return LiveRatesOut(success=False, rates=None, error=str(exc))
        return LiveRatesOut(
            success=True,
            rates=karat_rates(last.rate_per_gram),
            source="last saved rate (live source unavailable)",
            note="Live source unavailable — showing your last saved rate. Verify before applying.",
        )
    return LiveRatesOut(
        success=True,
        rates=live.rates,
        source=SOURCE,
        gold_usd_per_oz=live.usd_per_ounce,
        usd_to_inr=live.usd_to_inr,
        note="Approximate Indian retail price including duties",
    )


@router.post("/auto-update", response_model=RatesUpdated)
def update_from_market(db: Db):
    try:
        live = fetch_live_rates()
    except GoldRateError as exc:
        raise HTTPException(502, f"Live rate fetch failed: {exc}") from exc
    save_rates(db, live.rates, source="auto-live")
    db.commit()
    return RatesUpdated(rates=live.rates, source=SOURCE)


@router.get(
    "/history", response_model=DataResponse[list[HistoryPoint]], response_model_exclude_none=True
)
def rate_history(db: Db):
    """The last rate of each day (UTC), for 30 days."""
    rows = db.scalars(
        select(GoldRateHistory)
        .where(GoldRateHistory.recorded_at >= utcnow() - timedelta(days=30))
        .order_by(GoldRateHistory.recorded_at, GoldRateHistory.id)
    )
    days: dict = {}
    for row in rows:
        day = days.setdefault(row.recorded_at.date(), {"date": f"{row.recorded_at:%d %b}"})
        if row.karat in ("24K", "22K", "18K"):
            day[row.karat] = row.rate
    return {"data": list(days.values())}
