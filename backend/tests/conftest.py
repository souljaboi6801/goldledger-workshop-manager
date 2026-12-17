import time
from collections.abc import Iterator
from types import SimpleNamespace

import jwt
import pixeltable_pgserver
import pytest
from alembic import command
from alembic.config import Config
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text
from sqlalchemy.orm import Session

from app import security
from app.config import BACKEND_DIR, get_settings, to_psycopg_url
from app.db import get_db, get_engine
from app.main import app
from app.models import Base, Customer, Employee, Model, TwoFactorSession

EMAIL = "admin@example.com"


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture
def db_conn() -> Iterator[Connection]:
    """Connection to gold-due-dev that Postgres itself refuses to let write."""
    with get_engine().connect() as conn:
        conn.execute(text("SET TRANSACTION READ ONLY"))
        yield conn
        conn.rollback()


@pytest.fixture(scope="session")
def local_engine(tmp_path_factory) -> Iterator[Engine]:
    """A throwaway Postgres on this machine, built by running all migrations."""
    server = pixeltable_pgserver.get_server(tmp_path_factory.mktemp("pg"), cleanup_mode="delete")
    engine = create_engine(to_psycopg_url(server.get_uri()))
    with engine.begin() as conn:
        # The roles behind Supabase's public API.
        conn.execute(text("CREATE ROLE anon"))
        conn.execute(text("CREATE ROLE authenticated"))
        conn.execute(text("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon"))
        conn.execute(
            text("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated")
        )
        config = Config(str(BACKEND_DIR / "alembic.ini"))
        config.attributes["connection"] = conn
        command.upgrade(config, "head")
    yield engine
    engine.dispose()
    server.cleanup()


@pytest.fixture
def local_db(local_engine) -> Iterator[Session]:
    """Session on the local Postgres. All tables are emptied after the test."""
    with Session(local_engine) as session:
        yield session
    with local_engine.begin() as conn:
        tables = ", ".join(f'"{name}"' for name in Base.metadata.tables)
        conn.execute(text(f"TRUNCATE {tables} CASCADE"))


@pytest.fixture
def api(client, local_db, local_engine) -> Iterator[TestClient]:
    """The API running on the local Postgres."""

    def override() -> Iterator[Session]:
        with Session(local_engine) as session:
            yield session

    app.dependency_overrides[get_db] = override
    yield client
    app.dependency_overrides.clear()


@pytest.fixture(scope="session")
def signing_key() -> ec.EllipticCurvePrivateKey:
    return ec.generate_private_key(ec.SECP256R1())


@pytest.fixture(autouse=True)
def isolate_external_services(monkeypatch, signing_key):
    """Tokens are checked against a test key, and no test can send a real email."""
    key = SimpleNamespace(key=signing_key.public_key())
    jwks = SimpleNamespace(get_signing_key_from_jwt=lambda token: key)
    monkeypatch.setattr(security, "get_jwks_client", lambda: jwks)

    def blocked(*args, **kwargs):
        raise AssertionError("a test tried to send a real email")

    monkeypatch.setattr("resend.Emails.send", blocked)

    def no_network(*args, **kwargs):
        raise AssertionError("a test tried to reach the internet")

    # Whatever is in .env: no test can send a WhatsApp message or ask for gold prices.
    monkeypatch.setattr("app.services.whatsapp._client", no_network)
    monkeypatch.setattr("app.services.gold_rate.httpx.get", no_network)
    # No test talks to a language model: a test gives the assistant its own fake one.
    monkeypatch.setattr("app.ai.agent.connect", no_network)
    monkeypatch.setattr(get_settings(), "whatsapp_allowed_numbers", "")
    assert get_settings().jwt_issuer.startswith("https://")


@pytest.fixture
def make_token(signing_key):
    def make(key=signing_key, algorithm="ES256", drop=(), **overrides):
        now = int(time.time())
        claims = {
            "iss": get_settings().jwt_issuer,
            "aud": "authenticated",
            "sub": "user-1",
            "email": EMAIL,
            "session_id": "session-1",
            "iat": now,
            "exp": now + 3600,
        } | overrides
        for name in drop:
            del claims[name]
        return jwt.encode(claims, key, algorithm=algorithm)

    return make


@pytest.fixture
def auth(make_token):
    return lambda **overrides: {"Authorization": f"Bearer {make_token(**overrides)}"}


@pytest.fixture
def admin(api, auth, local_db) -> TestClient:
    """The API, logged in with 2FA done."""
    local_db.add(TwoFactorSession(session_id="session-1", user_id="user-1"))
    local_db.commit()
    api.headers.update(auth())
    return api


@pytest.fixture
def people(local_db) -> dict[str, str]:
    rows = [
        Customer(name="Test Customer", phone="9000000001", customer_code="1"),
        Model(name="Chain"),
        Employee(name="Worker", role="Polish"),
    ]
    local_db.add_all(rows)
    local_db.commit()
    return dict(zip(("customer", "model", "employee"), (row.id for row in rows), strict=True))


@pytest.fixture
def new_bill(admin, people):
    """Create a bill through the API and return its item ids."""

    def create(items=1, weight=10, bill_no="B-1", token_no=1, **body):
        response = admin.post(
            "/orders/bulk-submit",
            json={
                "customerId": people["customer"],
                "tokenNo": token_no,
                "billNo": bill_no,
                "items": [{"weight": weight, "modelId": people["model"]} for _ in range(items)],
            }
            | body,
        )
        assert response.status_code == 200, response.json()
        return [order["id"] for order in response.json()["orders"]]

    return create


@pytest.fixture
def in_processing(admin, people, new_bill):
    def create(*args, **kwargs):
        ids = new_bill(*args, **kwargs)
        for order_id in ids:
            url = f"/orders/{order_id}/assign"
            assert admin.post(url, json={"employeeId": people["employee"]}).status_code == 200
        return ids

    return create
