import re
import time
from datetime import timedelta
from threading import Barrier, Thread

import jwt
import pytest
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import security
from app.config import get_settings
from app.main import app
from app.models import LoginOtp, TwoFactorSession
from app.models.base import utcnow
from app.security import CurrentUser
from app.services.otp import verify_otp

EMAIL = "admin@example.com"
OPEN_ENDPOINTS = {"/health"}
PASSWORD_STEP_ENDPOINTS = {"/auth/request-otp", "/auth/verify-otp"}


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
def sent(monkeypatch):
    """Emails that would have been sent."""
    emails = []
    monkeypatch.setattr("resend.Emails.send", emails.append)
    settings = get_settings()
    monkeypatch.setattr(settings, "admin_2fa_email", "owner@example.com")
    monkeypatch.setattr(settings, "resend_api_key", type(settings.database_url)("re_test"))
    return emails


def code_of(db: Session) -> str:
    db.expire_all()
    return db.scalars(select(LoginOtp.otp)).one()


def wrong(code: str) -> str:
    return "100000" if code != "100000" else "100001"


# ── the whole flow ──────────────────────────────────────────────────────────────


def test_api_is_closed_until_the_code_is_verified(api, auth, sent, local_db):
    headers = auth()
    blocked = api.get("/auth/me", headers=headers)
    assert blocked.status_code == 403
    assert blocked.json() == {"error": "Two-factor verification required"}

    response = api.post("/auth/request-otp", headers=headers)
    assert (response.status_code, response.json()) == (200, {"success": True})
    code = code_of(local_db)
    assert code not in response.text
    assert api.get("/auth/me", headers=headers).status_code == 403

    response = api.post("/auth/verify-otp", headers=headers, json={"otp": f" {code} "})
    assert (response.status_code, response.json()) == (200, {"success": True})
    assert api.get("/auth/me", headers=headers).json() == {"email": EMAIL}


def test_verification_covers_one_login_session_only(api, auth, sent, local_db):
    api.post("/auth/request-otp", headers=auth())
    api.post("/auth/verify-otp", headers=auth(), json={"otp": code_of(local_db)})
    assert api.get("/auth/me", headers=auth()).status_code == 200
    assert api.get("/auth/me", headers=auth(session_id="session-2")).status_code == 403
    assert api.get("/auth/me", headers=auth(sub="user-2")).status_code == 403


def test_every_other_endpoint_requires_two_factor(api, auth):
    """Guards later phases: an endpoint added without require_user fails here."""
    closed = set()
    for path, methods in app.openapi()["paths"].items():
        if path in OPEN_ENDPOINTS | PASSWORD_STEP_ENDPOINTS:
            continue
        url = re.sub(r"{.*?}", "1", path)
        for method in methods:
            assert api.request(method, url).status_code == 401, f"{method} {path} is open"
            response = api.request(method, url, headers=auth())
            assert response.status_code == 403, f"{method} {path} skips 2FA"
            closed.add(path)
    assert "/auth/me" in closed


# ── tokens ──────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("path", sorted(PASSWORD_STEP_ENDPOINTS))
def test_otp_endpoints_need_the_password_step_first(api, path):
    response = api.post(path, json={"otp": "123456"})
    assert (response.status_code, response.json()) == (401, {"error": "Unauthorized"})


@pytest.mark.parametrize(
    "bad",
    [
        {"exp": int(time.time()) - 3600},
        {"iss": "https://someone-else.supabase.co/auth/v1"},
        {"aud": "anon"},
        {"email": ""},
        {"session_id": ""},
        {"drop": ("session_id",)},
        {"drop": ("exp",)},
        {"key": "a-shared-secret-that-is-long-enough", "algorithm": "HS256"},
        {"key": None, "algorithm": "none"},
    ],
    ids=lambda bad: "-".join(f"{k}" for k in bad),
)
def test_bad_tokens_are_rejected(api, auth, bad):
    assert api.get("/auth/me", headers=auth(**bad)).status_code == 401


def test_token_signed_with_another_key_is_rejected(api, auth):
    from cryptography.hazmat.primitives.asymmetric import ec

    other_key = ec.generate_private_key(ec.SECP256R1())
    assert api.get("/auth/me", headers=auth(key=other_key)).status_code == 401


def test_garbage_and_wrong_scheme_are_rejected(api):
    for value in ("Bearer nonsense", "Basic abc", "Bearer "):
        assert api.get("/auth/me", headers={"Authorization": value}).status_code == 401


def test_503_when_supabase_keys_cannot_be_loaded(api, auth, monkeypatch):
    class Down:
        def get_signing_key_from_jwt(self, token):
            raise jwt.PyJWKClientConnectionError("offline")

    monkeypatch.setattr(security, "get_jwks_client", Down)
    assert api.get("/auth/me", headers=auth()).status_code == 503


# ── codes ───────────────────────────────────────────────────────────────────────


def test_code_is_emailed_to_the_admin_not_to_the_login_address(api, auth, sent, local_db):
    api.post("/auth/request-otp", headers=auth(email="<b>x</b>@example.com"))
    (email,) = sent
    assert email["to"] == "owner@example.com"
    assert code_of(local_db) in email["subject"]
    assert "&lt;b&gt;x&lt;/b&gt;@example.com" in email["html"]


def test_three_wrong_codes_lock_the_code(api, auth, sent, local_db):
    api.post("/auth/request-otp", headers=auth())
    code = code_of(local_db)

    def attempt(otp):
        response = api.post("/auth/verify-otp", headers=auth(), json={"otp": otp})
        return response.status_code, response.json()

    assert attempt(wrong(code)) == (400, {"error": "Incorrect code", "attemptsRemaining": 2})
    assert attempt(wrong(code)) == (400, {"error": "Incorrect code", "attemptsRemaining": 1})
    assert attempt(wrong(code)) == (
        400,
        {
            "error": "Too many attempts. Please log in again.",
            "attemptsRemaining": 0,
            "lockout": True,
        },
    )
    # Even the right code is dead now.
    assert attempt(code) == (400, {"error": "Invalid or expired code"})
    assert api.get("/auth/me", headers=auth()).status_code == 403


def test_code_works_only_once(api, auth, sent, local_db):
    api.post("/auth/request-otp", headers=auth())
    body = {"otp": code_of(local_db)}
    assert api.post("/auth/verify-otp", headers=auth(), json=body).status_code == 200
    second = api.post("/auth/verify-otp", headers=auth(session_id="session-2"), json=body)
    assert second.json() == {"error": "Invalid or expired code"}


def test_code_expires_after_ten_minutes(api, auth, sent, local_db):
    api.post("/auth/request-otp", headers=auth())
    code = code_of(local_db)
    ttl = local_db.scalars(select(LoginOtp.expires_at)).one() - utcnow()
    assert timedelta(minutes=9) < ttl <= timedelta(minutes=10)

    local_db.execute(update(LoginOtp).values(expires_at=utcnow() - timedelta(seconds=1)))
    local_db.commit()
    response = api.post("/auth/verify-otp", headers=auth(), json={"otp": code})
    assert response.json() == {"error": "Invalid or expired code"}


def test_new_code_replaces_the_old_one(api, auth, sent, local_db):
    api.post("/auth/request-otp", headers=auth())
    first_id = local_db.scalars(select(LoginOtp.id)).one()
    api.post("/auth/request-otp", headers=auth())
    local_db.expire_all()
    assert local_db.scalars(select(LoginOtp.id)).one() != first_id


def test_code_belongs_to_the_email_that_asked(api, auth, sent, local_db):
    api.post("/auth/request-otp", headers=auth())
    other = auth(email="other@example.com", sub="user-2", session_id="session-2")
    response = api.post("/auth/verify-otp", headers=other, json={"otp": code_of(local_db)})
    assert response.json() == {"error": "Invalid or expired code"}


def test_simultaneous_guesses_still_get_only_three_attempts(local_engine, local_db):
    """Several server instances checking at once must not allow extra guesses."""
    local_db.add(LoginOtp(email=EMAIL, otp="654321", expires_at=utcnow() + timedelta(minutes=5)))
    local_db.commit()
    user, barrier, results = CurrentUser("user-1", EMAIL, "session-1"), Barrier(8), []

    def guess():
        with Session(local_engine) as db:
            db.connection()  # connect first, so all guesses really start together
            barrier.wait()
            results.append(verify_otp(db, user, "111111").error)

    threads = [Thread(target=guess) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert results.count("Incorrect code") == 2
    assert results.count("Too many attempts. Please log in again.") == 1
    assert results.count("Invalid or expired code") == 5


@pytest.mark.parametrize("body", [{}, {"otp": ""}, {"otp": None}, {"otp": "1" * 21}])
def test_invalid_body_gives_400_in_the_frontend_error_shape(api, auth, body):
    response = api.post("/auth/verify-otp", headers=auth(), json=body)
    assert response.status_code == 400
    assert response.json()["error"][0]["path"] == ["otp"]


def test_email_failure_is_reported_without_details(api, auth, sent, monkeypatch):
    from resend.exceptions import ResendError

    def fail(_):
        raise ResendError(code=403, error_type="x", message="secret detail", suggested_action="")

    monkeypatch.setattr("resend.Emails.send", fail)
    response = api.post("/auth/request-otp", headers=auth())
    assert (response.status_code, response.json()) == (
        500,
        {"error": "Could not send verification code"},
    )


def test_missing_email_setup_is_reported(api, auth, sent, monkeypatch):
    monkeypatch.setattr(get_settings(), "resend_api_key", None)
    response = api.post("/auth/request-otp", headers=auth())
    assert response.json() == {"error": "RESEND_API_KEY is not configured"}


# ── CORS ────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("origin", "allowed"),
    [(get_settings().frontend_url, True), ("https://evil.example.com", False)],
)
def test_cors_allows_only_the_frontend(client, origin, allowed):
    response = client.options(
        "/auth/me",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert (response.headers.get("access-control-allow-origin") == origin) is allowed


def test_verified_sessions_are_out_of_reach_of_the_public_api(local_engine):
    from sqlalchemy import text

    with local_engine.connect() as conn:
        for role in ("anon", "authenticated"):
            for table in (TwoFactorSession.__tablename__, '"LoginOtp"', "alembic_version"):
                assert not conn.scalar(
                    text(
                        "SELECT has_table_privilege(:role, :table, 'select,insert,update,delete')"
                    ),
                    {"role": role, "table": table},
                )
