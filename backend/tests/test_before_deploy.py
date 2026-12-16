"""The step before a deploy may change only the demo database, and only for production."""

import pytest
from sqlalchemy import make_url

from app.config import Settings
from app.services.demo_data import DEMO_PROJECT
from scripts import before_deploy

DEMO = f"postgresql://postgres.{DEMO_PROJECT}:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
OTHER = "postgresql://postgres.other:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"


@pytest.fixture
def run(monkeypatch):
    upgrades = []
    monkeypatch.setattr(
        before_deploy.command, "upgrade", lambda config, target: upgrades.append(target)
    )

    def start(url, environment):
        monkeypatch.setattr(Settings, "migration_db_url", property(lambda self: make_url(url)))
        if environment is None:
            monkeypatch.delenv("VERCEL_ENV", raising=False)
        else:
            monkeypatch.setenv("VERCEL_ENV", environment)
        return before_deploy.main(), upgrades

    return start


def test_production_updates_the_demo_database(run):
    assert run(DEMO, "production") == (0, ["head"])


@pytest.mark.parametrize("environment", ["preview", "development", None])
def test_other_deploys_leave_the_database_alone(run, environment):
    assert run(DEMO, environment) == (0, [])


def test_another_database_stops_the_deploy(run):
    assert run(OTHER, "production") == (1, [])
