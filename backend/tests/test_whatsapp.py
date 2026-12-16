import logging
from types import SimpleNamespace

import pytest
import requests
from pydantic import SecretStr
from sqlalchemy import select
from twilio.base.exceptions import TwilioRestException

from app.config import get_settings
from app.models import Customer, DuePayment, Order
from app.services import notify, whatsapp
from tests.test_orders import finish, total_due

OWN = "9000000001"
ALERT = "/whatsapp/send-alert"


@pytest.fixture
def outbox(monkeypatch):
    """A fake Twilio. Only OWN is allowed. Set `fail` to make sending fail."""
    box = SimpleNamespace(sent=[], fail=None)

    def create(*, to, from_, body):
        if box.fail:
            raise box.fail
        box.sent.append(SimpleNamespace(to=to, sender=from_, body=body))

    client = SimpleNamespace(messages=SimpleNamespace(create=create))
    monkeypatch.setattr(whatsapp, "_client", lambda: client)
    monkeypatch.setattr(get_settings(), "whatsapp_allowed_numbers", OWN)
    monkeypatch.setattr(get_settings(), "twilio_whatsapp_from", "whatsapp:+14155238886")
    return box


@pytest.fixture
def bill_with_due(admin, in_processing, outbox):
    """A finished bill: the customer owes 3 g. The outbox is empty again."""
    ids = in_processing()
    finish(admin, ids)
    outbox.sent.clear()
    return ids


def customer(db) -> Customer:
    db.expire_all()
    return db.scalar(select(Customer).where(Customer.phone == OWN))


# --- The guard: who can receive a message ---


@pytest.mark.parametrize(
    ("phone", "expected"),
    [
        ("9000000001", "919000000001"),
        ("+91 90000 00001", "919000000001"),
        ("09000000001", "919000000001"),
        # v1 took the 91 for a country code and sent to a wrong number.
        ("9100000001", "919100000001"),
        ("whatsapp:+14155238886", "14155238886"),
        ("12345", None),
        ("", None),
        (None, None),
    ],
)
def test_normalize_phone(phone, expected):
    assert whatsapp.normalize_phone(phone) == expected


def test_only_allowed_numbers_receive_messages(outbox, monkeypatch):
    assert whatsapp.send("+91 90000 00001", "hi") == "sent"
    assert whatsapp.send("9000000002", "hi") == "blocked"
    assert whatsapp.send("12345", "hi") == "blocked"
    assert whatsapp.send(None, "hi") == "skipped"
    [message] = outbox.sent
    assert (message.to, message.sender) == ("whatsapp:+919000000001", "whatsapp:+14155238886")

    monkeypatch.setattr(get_settings(), "whatsapp_allowed_numbers", "9000000003, +919000000002")
    assert whatsapp.send("9000000002", "hi") == "sent"
    assert whatsapp.send(OWN, "hi") == "blocked"


@pytest.mark.parametrize("allowed", ["", " ", ",", "12345"])
def test_nobody_receives_messages_without_the_setting(outbox, monkeypatch, allowed):
    monkeypatch.setattr(get_settings(), "whatsapp_allowed_numbers", allowed)
    for phone in (OWN, "12345", "", None):
        assert whatsapp.send(phone, "hi") in ("blocked", "skipped")
    assert outbox.sent == []


@pytest.mark.parametrize("sender", [None, "", "whatsapp:+919000000009"])
def test_only_the_sandbox_can_send(outbox, monkeypatch, sender):
    monkeypatch.setattr(get_settings(), "twilio_whatsapp_from", sender)
    assert whatsapp.send(OWN, "hi") == "failed"
    assert outbox.sent == []


@pytest.mark.parametrize(
    "error",
    [TwilioRestException(400, "/x", f"bad number {OWN}", 63015), requests.Timeout(OWN)],
)
def test_twilio_errors_are_reported_without_the_number(outbox, caplog, error):
    outbox.fail = error
    with caplog.at_level(logging.INFO):
        assert whatsapp.send(OWN, "hi") == "failed"
    assert "WhatsApp not sent" in caplog.text
    assert OWN not in caplog.text


def test_too_long_message_is_not_sent(outbox):
    assert whatsapp.send(OWN, "x" * 1601) == "failed"
    assert outbox.sent == []


def test_client_has_a_timeout(monkeypatch):
    monkeypatch.undo()  # the test setup replaced _client
    monkeypatch.setattr(get_settings(), "twilio_account_sid", "ACfake")
    monkeypatch.setattr(get_settings(), "twilio_auth_token", SecretStr("fake"))
    whatsapp._client.cache_clear()
    assert whatsapp._client().http_client.timeout == whatsapp.TIMEOUT_SECONDS
    whatsapp._client.cache_clear()


# --- Messages after saving ---


def test_new_bill_and_correction(admin, new_bill, outbox, people):
    ids = new_bill(2)
    [message] = outbox.sent
    assert "Bill No: B-1 | Token: #1" in message.body
    assert "*1. Chain*" in message.body
    assert "*2. Chain*" in message.body

    answer = admin.patch(f"/orders/{ids[1]}/edit", json={"length": "18+2"}).json()
    assert answer["whatsapp"] == "sent"
    assert "Corrected Order Details" in outbox.sent[1].body
    assert "நீளம்: 18+2 INCH" in outbox.sent[1].body

    for order_id in ids:
        admin.post(f"/orders/{order_id}/assign", json={"employeeId": people["employee"]})
    answer = admin.patch(f"/orders/{ids[0]}/edit", json={"length": "20"}).json()
    assert (answer["whatsapp"], len(outbox.sent)) == ("none", 2)


def test_one_message_per_delivery(admin, in_processing, outbox):
    ids = in_processing(3)
    finish(admin, ids[:2])
    outbox.sent.clear()
    answer = admin.post("/orders/deliver-batch", json={"orderIds": ids[:2]}).json()
    assert (answer["whatsapp"], answer["isFinal"]) == ("sent", False)
    [message] = outbox.sent
    assert message.body.count("*Item: Chain*") == 2
    assert "மொத்தம்: 13.000g" in message.body
    assert "- Chain - Expected: —" in message.body


def test_payment_message_counts_the_new_payment(admin, bill_with_due, outbox, people, local_db):
    body = {"customerId": people["customer"], "relatedOrderId": bill_with_due[0]}
    answer = admin.post("/due/payment", json=body | {"amountPaid": 1}).json()
    assert (answer["whatsapp"], answer["newTotalDue"]) == ("sent", 2)
    assert "Pay பண்ணியது: 1.000g" in outbox.sent[0].body
    assert "மீதமுள்ள Due: 2.000g" in outbox.sent[0].body
    assert customer(local_db).last_whatsapp_alert_at is not None

    # Paid too much, then the shop hands the rest back.
    admin.post("/due/payment", json=body | {"amountPaid": 3})
    assert "மீதமுள்ளது: 1.000g (கடை கடன்)" in outbox.sent[1].body
    answer = admin.post("/due/payment", json=body | {"amountPaid": 1}).json()
    assert answer["newTotalDue"] == 0
    assert "Return பண்ணியது: 1.000g" in outbox.sent[2].body
    assert "முழுவதும் Clear" in outbox.sent[2].body


def test_add_weight_message(admin, new_bill, bill_with_due, outbox):
    answer = admin.post(f"/orders/{bill_with_due[0]}/add-weight", json={"amount": 0.5}).json()
    assert (answer["whatsapp"], answer["newDue"]) == ("sent", 2.5)
    assert "Pay பண்ணியது: 0.500g" in outbox.sent[0].body
    assert "மீதமுள்ள Due: 2.500g" in outbox.sent[0].body
    # The bill is not finished: the due did not change, so there is nothing to tell.
    [waiting] = new_bill(bill_no="B-2", token_no=2)
    outbox.sent.clear()
    answer = admin.post(f"/orders/{waiting}/add-weight", json={"amount": 0.5}).json()
    assert (answer["whatsapp"], outbox.sent) == ("none", [])


def test_failed_message_never_undoes_the_payment(
    admin, bill_with_due, outbox, people, local_db, monkeypatch
):
    body = {
        "customerId": people["customer"], "relatedOrderId": bill_with_due[0], "amountPaid": 1,
    }  # fmt: skip
    outbox.fail = TwilioRestException(500, "/x", "down")
    answer = admin.post("/due/payment", json=body)
    assert (answer.status_code, answer.json()["whatsapp"]) == (201, "failed")
    assert customer(local_db).last_whatsapp_alert_at is None

    def broken(*args, **kwargs):
        raise RuntimeError("bug in the text")

    monkeypatch.setattr(notify.messages, "due_update", broken)
    answer = admin.post("/due/payment", json=body)
    assert (answer.status_code, answer.json()["whatsapp"]) == (201, "failed")
    assert answer.json()["newTotalDue"] == total_due(local_db) == 1
    assert len(local_db.scalars(select(DuePayment)).all()) == 2


# --- Reminders ---


def test_single_alert(admin, bill_with_due, outbox, people, local_db):
    preview = admin.post(ALERT, json={"customerId": people["customer"], "preview": True}).json()
    assert "Bill B-1 (Token #1): Chain → Due: 3.000g" in preview["message"]
    assert (outbox.sent, customer(local_db).last_whatsapp_alert_at) == ([], None)

    assert admin.post(ALERT, json={"customerId": people["customer"]}).json() == {"success": True}
    assert outbox.sent[0].body == preview["message"]
    assert customer(local_db).last_whatsapp_alert_at is not None

    body = {"customerId": people["customer"], "customMessage": " My own words "}
    admin.post(ALERT, json=body)
    assert outbox.sent[1].body == "My own words"


def test_single_alert_refusals(admin, people, outbox, local_db):
    body = {"customerId": people["customer"]}

    def answer(**changes):
        for name, value in changes.items():
            setattr(row, name, value)
        local_db.commit()
        response = admin.post(ALERT, json=body)
        return response.status_code, response.json()

    row = customer(local_db)
    assert answer() == (400, {"error": "Customer has no outstanding due"})
    assert answer(total_due=2, phone=None) == (
        200, {"skipped": True, "customerName": "Test Customer"},
    )  # fmt: skip
    # Not 401 or 403: the screens log the user out on those.
    assert answer(phone="9000000002")[0] == 409
    outbox.fail = TwilioRestException(500, "/x", "down")
    assert answer(phone=OWN)[0] == 502
    assert outbox.sent == []
    assert admin.post(ALERT, json={"customerId": "nope"}).status_code == 404
    assert admin.post(ALERT, json={}).status_code == 400


def test_bulk_alert(admin, bill_with_due, outbox, local_db):
    local_db.add_all(
        [
            Customer(name="No Phone", customer_code="2", total_due=1),
            Customer(name="Other Number", phone="9000000002", customer_code="3", total_due=1),
            Customer(name="Shop Owes", phone=f"+91{OWN}", customer_code="4", total_due=-1),
            Customer(name="Settled", phone=f"0{OWN}", customer_code="5", total_due=0.0001),
        ]
    )
    local_db.commit()
    preview = admin.post(ALERT, json={"bulk": True, "preview": True}).json()
    assert (preview["count"], preview["skipped"], preview["blocked"]) == (1, ["No Phone"], 1)
    assert "வணக்கம் Test Customer" in preview["preview"]
    assert outbox.sent == []

    assert admin.post(ALERT, json={"bulk": True}).json() == {
        "sent": 1, "failed": 0, "total": 1, "skipped": ["No Phone"], "blocked": 1,
    }  # fmt: skip
    assert [message.to for message in outbox.sent] == ["whatsapp:+919000000001"]
    assert outbox.sent[0].body == preview["preview"]

    outbox.fail = TwilioRestException(500, "/x", "down")
    result = admin.post(ALERT, json={"bulk": True}).json()
    assert (result["sent"], result["failed"]) == (0, 1)


def test_nothing_is_sent_to_other_numbers_by_any_endpoint(admin, in_processing, outbox, local_db):
    customer(local_db).phone = "9000000002"
    local_db.commit()
    ids = in_processing()
    finish(admin, ids)
    order = local_db.get(Order, ids[0])
    body = {"customerId": order.customer_id, "relatedOrderId": order.id, "amountPaid": 1}
    assert admin.post("/due/payment", json=body).json()["whatsapp"] == "blocked"
    assert admin.post("/orders/deliver-batch", json={"orderIds": ids}).json()["whatsapp"] == (
        "blocked"
    )
    assert admin.post(ALERT, json={"bulk": True}).json()["blocked"] == 1
    assert outbox.sent == []
