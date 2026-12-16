"""Approximate Indian retail gold price: world price x USD-INR x 1.20."""

import logging
import math
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

import httpx

from app.services.weight_calc import Number, to_decimal

logger = logging.getLogger(__name__)

# v1 used api.metals.live, which no longer answers.
SPOT_URL = "https://api.gold-api.com/price/XAU"
FOREX_URL = "https://api.exchangerate-api.com/v4/latest/USD"
SOURCE = "gold-api.com + exchangerate-api.com"

GRAMS_PER_OUNCE = Decimal("31.1035")
# About 15% import duty + 3% GST + 2% margin.
INDIAN_PREMIUM = Decimal("1.2")


class GoldRateError(Exception):
    """The message is safe to show to the user."""


@dataclass
class LiveRates:
    rates: dict[str, int]
    usd_per_ounce: float
    usd_to_inr: float


def fetch_live_rates() -> LiveRates:
    spot = _number(SPOT_URL, lambda data: data["price"])
    if spot is None or spot < 500:
        raise GoldRateError("Could not fetch live gold price")
    # v1 went on with a fixed 83.5 here and could save a wrong price.
    inr = _number(FOREX_URL, lambda data: data["rates"]["INR"])
    if inr is None or inr <= 0:
        raise GoldRateError("Could not fetch the USD-INR rate")
    per_gram = to_decimal(spot) * to_decimal(inr) / GRAMS_PER_OUNCE
    return LiveRates(karat_rates(_round(per_gram * INDIAN_PREMIUM)), spot, inr)


def karat_rates(rate_24k: Number) -> dict[str, int]:
    base = to_decimal(rate_24k)
    return {f"{karat}K": _round(base * karat / 24) for karat in (24, 22, 18)}


def _round(value: Decimal) -> int:
    """Like Math.round."""
    return math.floor(value + Decimal("0.5"))


def _number(url: str, pick: Callable[[Any], Any]) -> float | None:
    try:
        response = httpx.get(url, timeout=8, follow_redirects=True)
        response.raise_for_status()
        value = float(pick(response.json()))
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        logger.warning("Gold rate source failed: %s %s", url, type(exc).__name__)
        return None
    return value if math.isfinite(value) else None
