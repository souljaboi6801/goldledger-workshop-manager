from pydantic import Field

from app.schemas.common import ResponseModel


class LiveRatesOut(ResponseModel):
    success: bool
    rates: dict[str, int] | None
    source: str | None = None
    gold_usd_per_oz: float | None = Field(default=None, alias="goldUSDPerOz")
    usd_to_inr: float | None = None
    note: str | None = None
    error: str | None = None


class RatesUpdated(ResponseModel):
    success: bool = True
    rates: dict[str, int]
    message: str = "Rates updated successfully"
    source: str


class HistoryPoint(ResponseModel):
    """One day. A karat without a rate that day is left out."""

    date: str
    k24: float | None = Field(default=None, alias="24K")
    k22: float | None = Field(default=None, alias="22K")
    k18: float | None = Field(default=None, alias="18K")
