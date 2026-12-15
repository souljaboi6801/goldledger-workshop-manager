import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, text

from app.db import get_engine
from app.main import app


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def db_conn() -> Connection:
    """Connection to gold-due-dev that Postgres itself refuses to let write."""
    with get_engine().connect() as conn:
        conn.execute(text("SET TRANSACTION READ ONLY"))
        yield conn
        conn.rollback()
