from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select

from app.models import GoldRate, GoldRateHistory
from app.models.base import utcnow
from app.services import gold_rate

SPOT, FOREX = gold_rate.SPOT_URL, gold_rate.FOREX_URL


@pytest.fixture
def market(monkeypatch):
    """Fake price sources. Change an answer to a status code or an exception to break one."""
    answers = {SPOT: {"price": 2650.5}, FOREX: {"rates": {"INR": 84.25}}}

    def get(url, **options):
        assert options["timeout"]
        answer = answers[url]
        if isinstance(answer, Exception):
            raise answer
        request = httpx.Request("GET", url)
        if isinstance(answer, int):
            return httpx.Response(answer, request=request)
        return httpx.Response(200, json=answer, request=request)

    monkeypatch.setattr(gold_rate.httpx, "get", get)
    return answers


def test_formula():
    # v1: Math.round(2650.5 * 84.25 / 31.1035 * 1.2) = 8615, then 22/24 and 18/24 of it.
    assert gold_rate.karat_rates(8615) == {"24K": 8615, "22K": 7897, "18K": 6461}


def test_live_rates_are_not_saved(admin, market, local_db):
    assert admin.get("/gold-rate/scrape").json() == {
        "success": True,
        "rates": {"24K": 8615, "22K": 7897, "18K": 6461},
        "source": "gold-api.com + exchangerate-api.com",
        "goldUSDPerOz": 2650.5,
        "usdToInr": 84.25,
        "note": "Approximate Indian retail price including duties",
    }
    assert local_db.scalars(select(GoldRate)).all() == []


BROKEN = [
    (SPOT, 503),
    (SPOT, httpx.ConnectError("down")),
    (SPOT, {"unexpected": 1}),
    (SPOT, {"price": 12}),
    (SPOT, ["a list"]),
    # v1 went on with a fixed 83.5 and could save a wrong price.
    (FOREX, 503),
    (FOREX, {"rates": {}}),
    (FOREX, {"rates": {"INR": 0}}),
]


@pytest.mark.parametrize(("url", "answer"), BROKEN)
def test_source_down(admin, market, local_db, url, answer):
    market[url] = answer
    body = admin.get("/gold-rate/scrape").json()
    assert (body["success"], body["rates"]) == (False, None)
    assert body["error"].startswith("Could not fetch")
    refused = admin.post("/gold-rate/auto-update")
    assert refused.status_code == 502
    assert refused.json()["error"].startswith("Live rate fetch failed: Could not fetch")
    assert local_db.scalars(select(GoldRate)).all() == []


def test_source_down_shows_the_last_saved_rate(admin, market, local_db):
    now = utcnow()
    local_db.add_all(
        [
            GoldRate(karat="24K", rate_per_gram=8000, updated_at=now - timedelta(days=1)),
            GoldRate(karat="24K", rate_per_gram=8400, updated_at=now),
            GoldRate(karat="22K", rate_per_gram=1, updated_at=now + timedelta(days=1)),
        ]
    )
    local_db.commit()
    market[SPOT] = 503
    body = admin.get("/gold-rate/scrape").json()
    assert body["rates"] == {"24K": 8400, "22K": 7700, "18K": 6300}
    assert body["source"] == "last saved rate (live source unavailable)"


def test_auto_update(admin, market, local_db):
    assert admin.post("/gold-rate/auto-update").json() == {
        "success": True,
        "rates": {"24K": 8615, "22K": 7897, "18K": 6461},
        "message": "Rates updated successfully",
        "source": "gold-api.com + exchangerate-api.com",
    }
    saved = {row.karat: row.rate_per_gram for row in local_db.scalars(select(GoldRate))}
    history = local_db.scalars(select(GoldRateHistory)).all()
    assert saved == {row.karat: row.rate for row in history}
    assert saved == {"24K": 8615, "22K": 7897, "18K": 6461}
    assert {row.source for row in history} == {"auto-live"}


def test_history_shows_the_last_rate_of_each_day(admin, local_db):
    noon = utcnow().replace(hour=12)

    def rate(days, hours, karat, value):
        at = noon - timedelta(days=days, hours=hours)
        return GoldRateHistory(karat=karat, rate=value, source="manual", recorded_at=at)

    local_db.add_all(
        [
            rate(3, 0, "24K", 8200),
            rate(3, 5, "24K", 8100),
            rate(3, 1, "22K", 7500),
            rate(3, 1, "14K", 5000),
            rate(5, 0, "18K", 6000),
            rate(40, 0, "24K", 1),
        ]
    )
    local_db.commit()
    assert admin.get("/gold-rate/history").json() == {
        "data": [
            {"date": f"{noon - timedelta(days=5):%d %b}", "18K": 6000},
            {"date": f"{noon - timedelta(days=3):%d %b}", "24K": 8200, "22K": 7500},
        ]
    }
