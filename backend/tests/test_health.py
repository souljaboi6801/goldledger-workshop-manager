import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.db import get_db
from app.main import app


@pytest.mark.db
def test_health_ok(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}


def test_health_reports_503_when_the_database_is_down(client, caplog):
    # Port 1 refuses connections.
    engine = create_engine("postgresql+psycopg://demo:s3cret@127.0.0.1:1/x?connect_timeout=2")

    def broken_db():
        with Session(engine) as session:
            yield session

    app.dependency_overrides[get_db] = broken_db
    try:
        response = client.get("/health")
    finally:
        app.dependency_overrides.clear()
    assert response.status_code == 503
    assert response.json() == {"status": "error", "database": "unreachable"}
    assert "s3cret" not in caplog.text
