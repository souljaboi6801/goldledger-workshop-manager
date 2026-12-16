"""The nightly reset deletes data, so only GitHub Actions may start it."""

import pytest
from pydantic import SecretStr
from sqlalchemy import select

from app.config import get_settings
from app.main import app
from app.models import Customer, DemoSession, TwoFactorSession
from app.models.base import utcnow
from app.services import demo_data

SECRET = "s" * 40
URL = "/jobs/reset-demo"


@pytest.fixture
def secret(monkeypatch):
    monkeypatch.setattr(get_settings(), "cron_secret", SecretStr(SECRET))


@pytest.fixture
def allow_local(monkeypatch):
    monkeypatch.setattr(demo_data, "is_demo_database", lambda url: True)


@pytest.fixture
def visitor_row(local_db):
    local_db.add(Customer(name="Visitor"))
    local_db.commit()
    return lambda: local_db.scalar(select(Customer.name).where(Customer.name == "Visitor"))


def test_the_right_secret_resets_the_shop(api, secret, allow_local, visitor_row, local_db):
    local_db.add_all(
        [
            TwoFactorSession(session_id="s", user_id="u"),
            DemoSession(session_id="d", expires_at=utcnow()),
        ]
    )
    local_db.commit()
    for _ in range(2):  # a repeat after a lost answer does no harm
        answer = api.post(URL, headers={"X-Cron-Secret": SECRET})
        assert answer.status_code == 200
        assert (answer.json()["customers"], answer.json()["orders"]) == (30, 120)
    assert visitor_row() is None
    assert local_db.get(TwoFactorSession, "s") and local_db.get(DemoSession, "d")


@pytest.mark.parametrize("sent", [None, "", "wrong", SECRET + "x", SECRET[:-1], "é"])
def test_a_wrong_secret_changes_nothing(api, secret, allow_local, visitor_row, sent):
    headers = {} if sent is None else {"X-Cron-Secret": sent.encode()}
    assert api.post(URL, headers=headers).status_code == 401
    assert visitor_row() == "Visitor"


@pytest.mark.parametrize("setting", [None, "", "short"])
def test_closed_without_a_proper_secret(api, allow_local, visitor_row, monkeypatch, setting):
    value = None if setting is None else SecretStr(setting)
    monkeypatch.setattr(get_settings(), "cron_secret", value)
    assert api.post(URL, headers={"X-Cron-Secret": setting or ""}).status_code == 401
    assert visitor_row() == "Visitor"


def test_an_admin_login_is_not_enough(admin, secret, allow_local, visitor_row):
    assert admin.post(URL).status_code == 401
    assert visitor_row() == "Visitor"


def test_never_on_another_database(api, secret, visitor_row):
    assert api.post(URL, headers={"X-Cron-Secret": SECRET}).status_code == 409
    assert visitor_row() == "Visitor"


def test_every_job_needs_the_secret(api, secret):
    jobs = [path for path in app.openapi()["paths"] if path.startswith("/jobs/")]
    assert jobs
    for path in jobs:
        assert api.post(path).status_code == 401
