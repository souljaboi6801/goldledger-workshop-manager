"""The message texts. fixtures/messages.json was recorded from v1's own message code."""

import json
from datetime import datetime
from pathlib import Path

import pytest

from app.config import get_settings
from app.models import DuePayment, Model, Order
from app.services import messages

CASES = json.loads((Path(__file__).parent / "fixtures/messages.json").read_text(encoding="utf-8"))


@pytest.fixture(autouse=True)
def shop_name(monkeypatch):
    monkeypatch.setattr(get_settings(), "shop_name", "Demo Jewellery Works")


def make_order(**data) -> Order:
    def date(value):
        return datetime.fromisoformat(value).replace(tzinfo=None) if value else None

    return Order(
        id=data["id"],
        bill_no=data["billNo"],
        token_no=data["tokenNo"],
        status=data["status"],
        created_at=date(data["createdAt"]),
        model=Model(name=data["model"]) if data["model"] else None,
        fineness=data["fineness"],
        touch_type=data["touchType"],
        touch_value=data["touchValue"],
        custom_purity=data["customPurity"],
        weight=data["weight"],
        length=data["length"],
        length_unit=data["lengthUnit"],
        clip=data["clip"],
        seal=data["seal"],
        final_weight=data["finalWeight"],
        finished_weight=data["finishedWeight"],
        wastage=data["wastage"],
        making_charges=data["makingCharges"],
        expected_delivery=date(data["expectedDelivery"]),
        order_balance=data["orderBalance"],
        original_balance=data["originalBalance"],
        gold_returned_immediately=data["goldReturnedImmediately"],
        due_payments=[DuePayment(amount_paid=amount) for amount in data["paid"]],
    )


def sample(**changes) -> Order:
    """The first recorded order, with some fields changed."""
    return make_order(**(CASES[0]["orders"][0] | changes))


def update(total, *orders, grams=1, **extra) -> str:
    bill = (orders[0].bill_no, orders[0].token_no)
    return messages.due_update(
        "Anitha", total, list(orders), changed_bill=bill, grams=grams, **extra
    )


@pytest.mark.parametrize("case", CASES, ids=lambda case: f"{case['kind']}: {case['name']}")
def test_same_text_as_v1(case):
    orders = [make_order(**data) for data in case["orders"]]
    if case["kind"] == "receiving":
        text = messages.receiving("Anitha", orders, corrected=case["corrected"])
    elif case["kind"] == "delivery":
        batch = [order for order in orders if order.id in case["batch"]]
        text = messages.delivery("Anitha", orders, batch)
    elif case["kind"] == "alert":
        text = messages.due_alert("Anitha", case["total"], orders)
    else:
        text = update(case["total"], *orders, grams=case["amount"])
    assert text == case["text"]


# --- Where v2 is different from v1 ---


def test_gold_returned_by_the_shop_is_not_called_a_payment():
    # The customer paid 4.75 on a due of 3.5, then the shop handed 1 back.
    order = sample(orderBalance=3.5, paid=[4.75, -1])
    text = update(-0.25, order, returned_by_shop=True)
    assert "கடை இன்று Return பண்ணியது: 1.000g" in text
    assert "Pay பண்ணியது" not in text
    assert "மீதமுள்ளது: 0.250g (கடை கடன்)" in text


def test_everything_clear_only_if_the_total_is_zero():
    paid = sample(orderBalance=3.5, paid=[3.5])
    assert "மொத்த Due முழுவதும் Clear" in update(0, paid)
    text = update(2, paid)
    assert "மொத்த Due முழுவதும் Clear" not in text
    assert "Total Due: 2.000g" in text


def test_due_update_lists_ten_bills():
    others = [sample(id=f"x{i}", billNo=f"M-{i}", orderBalance=1) for i in range(12)]
    text = update(13, sample(orderBalance=2, paid=[1]), *others)
    assert text.count("- Bill M-") == 10
    assert "Total Due: 13.000g" in text


def test_delivery_counts_what_was_paid_before():
    # v1 showed the first due, 1.25, although 1 was already paid.
    order = sample(status="delivered", weight=18, orderBalance=1.25, paid=[1])
    assert "செலுத்த வேண்டிய தங்கம்: 0.250g" in messages.delivery("Anitha", [order], [order])


def test_delivery_after_gold_was_returned_on_the_spot():
    order = sample(status="delivered", orderBalance=-1.93, goldReturnedImmediately=True)
    assert "நிலுவை இல்லை" in messages.delivery("Anitha", [order], [order])


def test_dates_are_indian_dates():
    # 20:00 UTC is already the next day in India.
    text = messages.receiving("Anitha", [sample(expectedDelivery="2026-12-19T20:00:00.000Z")])
    assert "Expected Delivery: 20 Dec 2026\n" in text
