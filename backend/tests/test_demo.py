"""The public demo: open to everybody, so it must stay inside its limits."""

from datetime import timedelta

import pytest
from sqlalchemy import select, update

from app.config import get_settings
from app.models import Customer, DemoSession, LoginOtp, RateLimit, TwoFactorSession
from app.models.base import utcnow
from app.services import demo
from tests.test_orders import finish


@pytest.fixture
def demo_on(monkeypatch):
    monkeypatch.setattr(demo, "is_demo_database", lambda url: True)


@pytest.fixture
def visitor(api, demo_on):
    """The API, opened with "Try the live demo"."""
    answer = api.post("/auth/demo")
    assert answer.status_code == 201
    api.headers.update({"Authorization": f"Bearer {answer.json()['token']}"})
    return api


@pytest.fixture
def twilio(monkeypatch, people):
    """Everything is allowed and set up: only the demo rule can stop a message."""
    sent = []
    monkeypatch.setattr("app.services.whatsapp._deliver", lambda to, body: sent.append(to))
    monkeypatch.setattr(get_settings(), "whatsapp_allowed_numbers", "9000000001")
    return sent


def test_one_click_opens_the_app(api, demo_on, local_db):
    answer = api.post("/auth/demo").json()
    assert answer["seconds"] == 3 * 3600
    headers = {"Authorization": f"Bearer {answer['token']}"}
    assert api.get("/customers", headers=headers).status_code == 200
    # The pass itself is not in the database, and it is not a 2FA login.
    [session] = local_db.scalars(select(DemoSession)).all()
    assert answer["token"] not in session.session_id
    assert local_db.scalars(select(TwoFactorSession)).all() == []


def test_never_on_another_database(api, local_db):
    assert api.post("/auth/demo").status_code == 404
    token = "demo_known"
    expires = utcnow() + timedelta(hours=1)
    local_db.add(DemoSession(session_id=demo.hash_token(token), expires_at=expires))
    local_db.commit()
    assert api.get("/customers", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_can_be_switched_off(visitor, monkeypatch):
    monkeypatch.setattr(get_settings(), "demo_enabled", False)
    assert visitor.post("/auth/demo").status_code == 404
    assert visitor.get("/customers").status_code == 401


def test_a_visit_ends(visitor, local_db):
    local_db.execute(update(DemoSession).values(expires_at=utcnow() - timedelta(seconds=1)))
    local_db.commit()
    assert visitor.get("/customers").status_code == 401


def test_a_made_up_pass_is_refused(api, demo_on):
    for token in ("demo_", "demo_x", "demo"):
        headers = {"Authorization": f"Bearer {token}"}
        assert api.get("/customers", headers=headers).status_code == 401


def test_a_visitor_cannot_use_the_admin_login(visitor, local_db):
    assert visitor.post("/auth/request-otp").status_code == 401
    assert visitor.post("/auth/verify-otp", json={"otp": "123456"}).status_code == 401
    assert local_db.scalars(select(LoginOtp)).all() == []


def test_a_visitor_never_sends_a_message(admin, demo_on, twilio, people, in_processing, local_db):
    url = "/whatsapp/send-alert"
    ids = in_processing(1, bill_no="D-1", token_no=1)
    assert finish(admin, ids, 12, 0).status_code == 200
    local_db.execute(update(Customer).values(last_whatsapp_alert_at=None))
    local_db.commit()
    twilio.clear()
    visitor = admin
    visitor.headers["Authorization"] = f"Bearer {admin.post('/auth/demo').json()['token']}"
    one = {"customerId": people["customer"]}
    assert "D-1" in visitor.post(url, json=one | {"preview": True}).json()["message"]
    bulk = visitor.post(url, json={"bulk": True, "preview": True}).json()
    assert (bulk["count"], bulk["blocked"]) == (1, 0)

    assert visitor.post(url, json=one).status_code == 409
    assert visitor.post(url, json={"bulk": True}).status_code == 409
    payment = one | {"relatedOrderId": ids[0], "amountPaid": 1}
    assert visitor.post("/due/payment", json=payment).json()["whatsapp"] == "demo"
    assert (
        visitor.post("/orders/deliver-batch", json={"orderIds": ids}).json()["whatsapp"] == "demo"
    )
    assert twilio == []
    assert local_db.scalars(select(Customer.last_whatsapp_alert_at)).all() == [None]


def test_the_admin_can_still_send(admin, demo_on, twilio, people, new_bill):
    new_bill()
    assert twilio == ["whatsapp:+919000000001"]


def test_new_visits_are_limited_per_address(api, demo_on, monkeypatch, local_db):
    monkeypatch.setattr(get_settings(), "vercel", True)

    def start(address):
        return api.post("/auth/demo", headers={"x-vercel-forwarded-for": address})

    assert {start("203.0.113.7").status_code for _ in range(10)} == {201}
    refused = start("203.0.113.7")
    assert refused.status_code == 429
    assert "Please try again in" in refused.json()["error"]
    assert int(refused.headers["Retry-After"]) <= 3600
    assert start("203.0.113.8").status_code == 201
    # All addresses of one IPv6 connection count together.
    assert {start(f"2001:db8:1:2::{i}").status_code for i in range(10)} == {201}
    assert start("2001:db8:1:2::99").status_code == 429
    assert not any("203.0.113" in key for key in local_db.scalars(select(RateLimit.key)))


def test_a_faked_address_header_does_not_help(api, demo_on):
    answers = [
        api.post("/auth/demo", headers={"x-forwarded-for": f"1.1.1.{i}"}).status_code
        for i in range(11)
    ]
    assert answers == [201] * 10 + [429]


def test_changes_are_limited_but_reading_is_not(visitor, local_db):
    visitor.post("/models", json={"name": "Ring"})
    local_db.execute(
        update(RateLimit).where(RateLimit.key.startswith("demo-change")).values(count=200)
    )
    local_db.commit()
    assert visitor.post("/models", json={"name": "Chain"}).status_code == 429
    assert visitor.get("/models").status_code == 200


def test_login_codes_are_limited(api, auth, monkeypatch):
    monkeypatch.setattr("app.routers.auth.send_otp_email", lambda email, otp: None)
    codes = [api.post("/auth/request-otp", headers=auth()).status_code for _ in range(7)]
    assert codes == [200] * 6 + [429]
    guesses = [
        api.post("/auth/verify-otp", headers=auth(), json={"otp": "000000"}).status_code
        for _ in range(16)
    ]
    assert guesses == [400] * 15 + [429]
    # Somebody else is not affected.
    assert api.post("/auth/request-otp", headers=auth(sub="user-2")).status_code == 200


def test_old_counters_are_removed(api, demo_on, local_db):
    local_db.add(RateLimit(key="old", window_start=utcnow() - timedelta(days=3), count=1))
    local_db.commit()
    api.post("/auth/demo")
    local_db.expire_all()
    assert "old" not in local_db.scalars(select(RateLimit.key)).all()
