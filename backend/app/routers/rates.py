"""Shop gold rates. Every saved rate is also added to the history for the trend graph."""

from collections.abc import Mapping
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import GoldRate, GoldRateHistory
from app.schemas.common import DataResponse
from app.schemas.masters import RateCreate, RateOut, RatesBulkCreate, RatesBulkResponse

router = APIRouter(prefix="/rates", tags=["rates"])
Db = Annotated[Session, Depends(get_db)]


@router.get("", response_model=DataResponse[list[RateOut]])
def list_rates(db: Db):
    rates = db.scalars(select(GoldRate).order_by(GoldRate.updated_at.desc(), GoldRate.id))
    return {"data": rates.all()}


@router.post("", response_model=DataResponse[RateOut], status_code=201)
def create_rate(body: RateCreate, db: Db):
    rate = GoldRate(karat=body.karat, rate_per_gram=body.rate_per_gram)
    db.add_all([rate, GoldRateHistory(karat=body.karat, rate=body.rate_per_gram, source="manual")])
    db.commit()
    return {"data": rate}


@router.post("/bulk", status_code=201)
def create_rates(body: RatesBulkCreate, db: Db) -> RatesBulkResponse:
    if not body.rates or min(body.rates.values()) <= 0:
        raise HTTPException(400, "No valid rates provided")
    save_rates(db, body.rates, body.source)
    db.commit()
    return RatesBulkResponse(count=len(body.rates))


def save_rates(db: Session, rates: Mapping[str, float], source: str) -> None:
    for karat, rate in rates.items():
        db.add(GoldRate(karat=karat, rate_per_gram=rate))
        db.add(GoldRateHistory(karat=karat, rate=rate, source=source))
