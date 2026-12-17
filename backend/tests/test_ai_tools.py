"""The tools of the AI must give exactly the numbers the screens show."""

from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select, update

from app.ai import draft, loss, shop
from app.ai.draft import DraftItemInput, OrderDraftInput, create_order_draft
from app.ai.loss import get_loss_report
from app.models import Customer, Employee, Model, Order
from app.models.base import utcnow
from app.services.demo_data import replace_demo_data
from tests.test_orders import finish

DAY = date(2026, 12, 16)


@pytest.fixture(autouse=True)
def fixed_day(monkeypatch):
    monkeypatch.setattr(shop, "today", lambda: DAY)
    monkeypatch.setattr(draft, "today", lambda: DAY)


@pytest.fixture
def due_bill(admin, in_processing):
    """A finished bill: 10 g given, so the due is what is used above that."""

    def create(token, due, items=1, wastage=0):
        ids = in_processing(items, bill_no=f"B-{token}", token_no=token)
        assert finish(admin, ids, 10 + due - wastage, wastage).status_code == 200
        return ids

    return create


# --- Customers and dues ---


def test_search_by_name_area_phone_and_number(local_db, people):
    local_db.add(Customer(name="Murugan K", city="Karur", phone="9000000002", customer_code="2"))
    local_db.commit()
    for text in ["murugan", " KARUR ", "9000000002", "2"]:
        found = shop.search_customer(local_db, text)
        assert [c.name for c in found.customers] == ["Murugan K"], text
        assert not found.similar_names_only
    assert shop.search_customer(local_db, "%").total_found == 0
    assert shop.search_customer(local_db, "  ").total_found == 0


def test_search_offers_similar_names_but_says_so(local_db, people):
    local_db.add(Customer(name="Murugan K"))
    local_db.commit()
    found = shop.search_customer(local_db, "Murugen")
    assert (found.similar_names_only, found.customers[0].name) == (True, "Murugan K")
    assert shop.search_customer(local_db, "Zzz").total_found == 0


def test_phone_numbers_never_reach_the_model(local_db, people, due_bill):
    due_bill(1, 1)
    found = shop.search_customer(local_db, "9000000001")
    answers = [
        found,
        shop.get_customer_dues(local_db, people["customer"]),
        shop.get_order(local_db, "B-1"),
        shop.list_orders(local_db),
        get_loss_report(local_db),
    ]
    assert found.total_found == 1
    assert not [a for a in answers if "9000000001" in a.model_dump_json()]


def test_dues_have_a_direction_and_add_up(admin, local_db, people, due_bill):
    first, _ = due_bill(1, 1.19, items=2), due_bill(2, -3)
    due_bill(3, 0)
    body = {"customerId": people["customer"], "relatedOrderId": first[0], "amountPaid": 1}
    assert admin.post("/due/payment", json=body).status_code == 201
    dues = shop.get_customer_dues(local_db, people["customer"])
    assert {b.bill_no: (b.due.grams, b.due.who_owes) for b in dues.open_bills} == {
        "B-1": ("0.190", "customer owes shop"),
        "B-2": ("3.000", "shop owes customer"),
    }
    total = dues.customer.total_due
    assert (total.grams, total.who_owes) == ("2.810", "shop owes customer")
    assert shop.get_customer_dues(local_db, "nobody") is None


def test_a_bill_has_no_due_before_every_item_is_finished(admin, local_db, in_processing):
    ids = in_processing(2, bill_no="B-9", token_no=9)
    finish(admin, ids[:1], 5, 0.5)
    [bill] = shop.get_order(local_db, " B-9 ").bills
    assert (bill.due, bill.status) == (None, "items at different stages")
    assert (bill.finished_grams, bill.wastage_grams) == ("5.000", "0.500")
    assert bill.gold_received_grams == "10.000"


def test_list_orders_filters(local_db, people, new_bill, due_bill):
    due_bill(1, 1)
    # 20:00 UTC on the 14th is already the 15th in the shop.
    new_bill(items=2, bill_no="B-2", token_no=2, recDate="2026-12-14T20:00:00Z")
    new_bill(bill_no="B-3", token_no=3, expectedDelivery="2026-12-15")
    new_bill(bill_no="B-4", token_no=4, expectedDelivery="2026-12-16")

    def bills(**filters):
        return {bill.bill_no for bill in shop.list_orders(local_db, **filters).bills}

    assert bills(status="completed") == {"B-1"}
    assert bills(overdue_only=True) == {"B-3"}  # the 16th is today, so not late yet
    the_15th = {"received_from": date(2026, 12, 15), "received_to": date(2026, 12, 15)}
    assert bills(**the_15th) == {"B-2"}
    assert bills(customer_id="nobody") == set()
    [two] = shop.list_orders(local_db, **the_15th).bills
    assert len(two.items) == 2


def test_long_lists_are_cut_but_counted(local_db, new_bill, monkeypatch):
    monkeypatch.setattr(shop, "MAX_BILLS", 2)
    for token in (1, 2, 3):
        new_bill(bill_no=f"B-{token}", token_no=token)
    answer = shop.list_orders(local_db)
    assert (answer.total_found, len(answer.bills)) == (3, 2)


def test_daily_summary(admin, local_db, people, new_bill, due_bill):
    owes, owed = due_bill(1, 2), due_bill(2, -3)
    local_db.execute(update(Order).values(rec_date=datetime(2026, 12, 1)))
    local_db.commit()
    for order_id, amount in [(owes[0], 0.5), (owed[0], 1)]:
        body = {"customerId": people["customer"], "relatedOrderId": order_id, "amountPaid": amount}
        assert admin.post("/due/payment", json=body).status_code == 201
    new_bill(items=3, weight=12.5, bill_no="B-3", token_no=3, recDate="2026-12-16T03:00:00Z")
    paid_on = shop.shop_day(datetime.fromisoformat(_last_payment_day(admin)))
    summary = shop.get_daily_summary(local_db, paid_on)
    assert summary.payments == 2
    assert summary.gold_paid_by_customers_grams == "0.500"
    assert summary.gold_returned_by_shop_grams == "1.000"
    assert (summary.customers_who_owe, summary.customers_shop_owes) == (0, 1)
    assert summary.shop_owes_grams == "0.500"  # 2 - 3 - 0.5 + 1
    received = shop.get_daily_summary(local_db, DAY)
    assert received.bills_received == 1
    assert received.gold_received_grams == "12.500"  # once for the bill, not for each item
    assert received.items_now["pending"] == 3
    assert received.items_now["completed"] == 2


def _last_payment_day(admin) -> str:
    return admin.get("/reports/due-payments").json()["data"][0]["paidAt"].removesuffix("Z")


# --- Loss report ---


def test_loss_marks_only_the_unusual_bill(local_db, due_bill):
    for token in range(1, 11):
        due_bill(token, 0, wastage=0.5 + token / 100)
    due_bill(11, 0, wastage=1.5, items=2)
    report = get_loss_report(local_db)
    assert (report.enough_bills, report.bills_checked) == (True, 11)
    [bill] = report.unusual_bills
    assert (bill.bill_no, bill.loss_percent, bill.wastage_grams) == ("B-11", "15.00", "1.500")
    assert (bill.verdict, bill.employee) == ("higher than usual", "Worker")
    assert Decimal(bill.normal_range.to_percent) < 8
    [employee] = report.by_employee
    assert (employee.name, employee.bills) == ("Worker", 11)


def test_loss_of_a_few_bills_is_not_judged(local_db, due_bill):
    for token in range(1, loss.MIN_BILLS):
        due_bill(token, 0, wastage=token)
    report = get_loss_report(local_db)
    assert (report.enough_bills, report.unusual_bills) == (False, [])


def test_loss_of_a_period_is_compared_with_all_bills(local_db, due_bill):
    for token in range(1, 10):
        due_bill(token, 0, wastage=0.5)
    due_bill(10, 0, wastage=2)
    local_db.execute(
        update(Order).where(Order.bill_no == "B-10").values(completed_at=datetime(2026, 11, 1))
    )
    local_db.commit()
    november = get_loss_report(local_db, date(2026, 11, 1), date(2026, 11, 30))
    assert (november.bills_checked, len(november.unusual_bills)) == (1, 1)
    assert get_loss_report(local_db, date(2026, 11, 2)).unusual_bills == []


def test_a_shared_bill_is_blamed_on_nobody(admin, local_db, in_processing):
    other = Employee(name="Second", role="Goldsmith")
    local_db.add(other)
    local_db.commit()
    ids = in_processing(2)
    local_db.execute(update(Order).where(Order.id == ids[0]).values(employee_id=other.id))
    local_db.commit()
    finish(admin, ids, 9, 1)
    report = get_loss_report(local_db)
    assert (report.bills_checked, report.by_employee) == (1, [])
    assert report.by_model[0].average_loss_percent == "10.00"


# --- Order draft ---

SAID = (
    "Test Customer ku chain, 12.5+12.5 inch, 22 karat seal, half touch 20, fineness 92,"
    " delivery 25 December"
)


def order(**fields) -> OrderDraftInput:
    item = DraftItemInput(
        model_name="chain", seal="22 Karat", length="12.5+12.5", length_unit="INCH"
    )
    values = {
        "customer": "Test Customer",
        "fineness": 92,
        "touch_value": 20,
        "touch_type": "half",
        "delivery_day": 25,
        "delivery_month": 12,
        "items": [item],
    }
    return OrderDraftInput(**(values | fields))


def draft_of(local_db, said=SAID, **fields):
    return create_order_draft(local_db, order(**fields), said)


def test_draft_is_complete_and_saves_nothing(local_db, people):
    result = draft_of(local_db)
    assert (result.missing, result.problems, result.not_said) == ([], [], [])
    assert result.next_step == draft.READY
    assert result.customer.customer_id == people["customer"]
    assert (result.weight, result.weight_grams) == (21.63, "21.630")
    assert result.expected_delivery == date(2026, 12, 25)
    [item] = result.items
    assert (item.model_id, item.seal, item.length) == (people["model"], "916", "12.5+12.5")
    assert not local_db.new and not local_db.dirty
    assert local_db.scalars(select(Order)).all() == []


def test_draft_says_what_to_ask(local_db, people):
    empty = OrderDraftInput(items=[DraftItemInput(), DraftItemInput(model_name="Chain")])
    assert create_order_draft(local_db, empty, "chain venum").missing == [
        "customer",
        "fineness",
        "gold weight or touch",
        "delivery date",
        "model of item 1",
    ]


def test_values_not_said_are_taken_out_and_asked_for(local_db, people):
    said = "Test Customer ku chain venum, touch 20, delivery nalaiku"
    item = DraftItemInput(
        model_name="Rope Chain", length="18", clip="S-Hook", seal="916", remarks="urgent"
    )
    result = draft_of(local_db, said, items=[item], delivery_in_days=1, custom_purity=99)
    # The date said wins over the one that was not said.
    assert result.not_said == [
        "fineness",
        "touch type",
        "custom purity",
        "length",
        "clip",
        "seal",
        "remarks",
    ]
    assert (result.fineness, result.touch_type, result.weight, result.custom_purity) == (
        0,
        None,
        0,
        0,
    )
    [kept] = result.items
    assert (kept.model_name, kept.length, kept.clip, kept.seal, kept.remarks) == (
        "Chain", "", "", "", ""
    )  # fmt: skip
    assert result.expected_delivery == DAY + timedelta(days=1)
    assert "touch type: half, full or purity" in result.missing
    assert {"fineness", "seal", "clip"} <= set(result.missing)


def test_touch_type_and_length_unit_are_never_assumed(local_db, people):
    said = "Test Customer ku chain 18, touch 20, fineness 92, delivery 25 December"
    item = DraftItemInput(model_name="chain", length="18", length_unit="INCH")
    result = draft_of(local_db, said, items=[item])
    assert (result.touch_type, result.weight, result.items[0].length_unit) == (None, 0, None)
    assert result.not_said == ["touch type", "length unit"]
    assert result.missing == ["touch type: half, full or purity", "length unit: inch, size or pidi"]


@pytest.mark.parametrize(
    ("said", "length", "unit"),
    [
        ("chain 18 inch", "18", "INCH"),
        ("chain 12.5 + 12.5 inch", "12.5+12.5", "INCH"),
        ("ring size 14", "14", "SIZE"),
        ("ring size 14.", "14", "SIZE"),
        ("ring 14 size", "14", "SIZE"),
        ("chain 18, 20 inch box", "18", None),
        ("ring 14", "14", None),
        ("chain 24 inch", "24 inch", "INCH"),
    ],
)
def test_a_unit_said_next_to_the_length_is_used(local_db, people, said, length, unit):
    item = DraftItemInput(model_name="chain", length=length)
    result = draft_of(local_db, f"{SAID} {said}", items=[item])
    wanted = length.removesuffix(" inch")
    assert (result.items[0].length, result.items[0].length_unit) == (wanted, unit)


@pytest.mark.parametrize(
    ("said", "fineness"),
    [
        ("fineness 92", 92),
        ("92 fineness", 0),  # the number before the label could belong to anything
        ("fineness: 91.6", 91.6),
        ("fineness 91.6. Friday", 91.6),  # a full stop ends the sentence, not the number
        ("fineness 92. no, fineness 91.6", 91.6),
        ("92", 0),  # a number without its label is never used
        ("fineness illa", 0),
    ],
)
def test_a_labelled_number_the_model_left_out_is_read(local_db, people, said, fineness):
    text = SAID.replace("fineness 92", said)
    result = draft_of(local_db, text, fineness=None)
    assert result.fineness == fineness
    assert ("fineness" in result.missing) == (not fineness)


def test_purity_touch_uses_the_custom_purity(local_db, people):
    said = SAID.replace("half touch 20", "touch 10 purity 99")
    result = draft_of(local_db, said, touch_value=10, touch_type="purity", custom_purity=99)
    assert (result.weight, result.missing) == (10.76, [])
    # Left out by the model, but said with its label.
    assert draft_of(local_db, said, touch_value=10, touch_type="purity").custom_purity == 99
    no_purity = said.replace("purity 99", "purity")
    assert draft_of(local_db, no_purity, touch_value=10, touch_type="purity").missing == [
        "custom purity"
    ]
    mixed = draft_of(local_db, SAID + " purity 99", custom_purity=99)
    assert mixed.problems == [
        "A custom purity was given, but not purity touch. Ask which is right."
    ]


@pytest.mark.parametrize(
    ("said", "fields", "wanted"),
    [
        ("delivery 5 January", {"delivery_day": 5, "delivery_month": 1}, date(2027, 1, 5)),
        ("delivery 16 Dec", {"delivery_day": 16, "delivery_month": 12}, DAY),
        ("delivery 10 Dec", {"delivery_day": 10, "delivery_month": 12}, date(2027, 12, 10)),
        ("delivery on the 20th", {"delivery_day": 20}, date(2026, 12, 20)),
        ("delivery on the 3rd", {"delivery_day": 3}, date(2027, 1, 3)),
        # A month that was not said is left out, not trusted.
        ("delivery on the 20th", {"delivery_day": 20, "delivery_month": 3}, date(2026, 12, 20)),
        ("innum 10 naal la", {"delivery_in_days": 10}, DAY + timedelta(days=10)),
        ("nalaiku venum", {"delivery_in_days": 1}, DAY + timedelta(days=1)),
        ("Friday delivery", {"delivery_weekday": "friday"}, date(2026, 12, 18)),
        ("velli kizhamai", {"delivery_weekday": "friday"}, date(2026, 12, 18)),
        ("Wednesday delivery", {"delivery_weekday": "wednesday"}, date(2026, 12, 23)),
        ("delivery 25 December", {"delivery_in_days": 4}, None),
        ("delivery soon", {"delivery_day": 25, "delivery_month": 12}, None),
    ],
)
def test_python_works_out_the_delivery_date(local_db, people, said, fields, wanted):
    dates = {"delivery_day": None, "delivery_month": None} | fields
    result = draft_of(local_db, f"{SAID.split(', delivery')[0]}, {said}", **dates)
    assert result.expected_delivery == wanted
    assert ("delivery date" in result.missing) == (wanted is None)


def test_a_date_that_does_not_exist_or_two_dates(local_db, people):
    result = draft_of(local_db, SAID + " 30 February", delivery_day=30, delivery_month=2)
    assert result.expected_delivery is None
    assert result.problems == ["That delivery date does not exist. Ask for it again."]
    both = draft_of(local_db, SAID + " or nalaiku", delivery_in_days=1)
    assert both.expected_delivery is None
    assert both.problems == [
        "The delivery date is not clear: 17 December 2026 or 25 December 2026. Ask which one."
    ]


def test_customer_is_found_only_by_what_was_said(local_db, people):
    local_db.add_all([Customer(name="Senthil Kumar"), Customer(name="Ashok Kumar")])
    local_db.add(Customer(name="Murugan K"))
    local_db.commit()

    def customer(name, said):
        result = draft_of(local_db, f"{said} {SAID.split(' ku ', 1)[1]}", customer=name)
        return result.customer and result.customer.name, result.problems

    assert customer("Senthil Kumar", "Senthil Kumar ku") == ("Senthil Kumar", [])
    assert customer("1", "customer 1 ku") == ("Test Customer", [])
    assert customer("Xavier Thomas", "Xavier Thomas ku") == (
        None,
        ['No customer found for "Xavier Thomas". Ask: create a new customer?'],
    )
    assert customer("Kumar", "Kumar ku") == (
        None,
        ['"Kumar" is not clear. Ask which one: Ashok Kumar, Senthil Kumar.'],
    )
    assert customer("Murugen", "Murugen ku") == (
        None,
        ['No customer called "Murugen". Ask: Murugan K, or a new customer?'],
    )
    # Picked by the model from a list, not said by the user.
    assert customer("Senthil Kumar", "Kumar ku") == (None, [])


def test_draft_never_guesses(local_db, people):
    local_db.add_all(
        [Model(name="Rope Chain"), Model(name="Lakshmi Ring"), Model(name="Band Ring")]
    )
    local_db.commit()
    said = SAID + " 25 gram. Items: ring, rope, crown, chain"
    names = ("ring", "rope", "crown", "Chain")
    result = draft_of(
        local_db, said, weight=25, items=[DraftItemInput(model_name=n) for n in names]
    )
    assert [item.model_name for item in result.items] == [None, "Rope Chain", None, "Chain"]
    assert result.problems == [
        "The weight given is 25.000 g, but touch and fineness give 21.630 g."
        " Ask which one is right.",
        '"ring" is not clear. Ask which one: Band Ring, Lakshmi Ring.',
        'There is no model called "crown".',
    ]
    # Only the said word of a longer name is looked up, so the owner is asked which one.
    ring = draft_of(local_db, SAID + " ring", items=[DraftItemInput(model_name="Lakshmi Ring")])
    assert ring.items[0].model_name is None
    assert ring.problems == ['"ring" is not clear. Ask which one: Band Ring, Lakshmi Ring.']
    # Words around the name are left out: "ku box chain" is "box chain".
    extra = draft_of(local_db, SAID, items=[DraftItemInput(model_name="ku chain")])
    assert (extra.items[0].model_name, extra.not_said) == ("Chain", [])


@pytest.mark.parametrize(
    ("written", "said", "seal"),
    [
        ("916 seal", "916 seal", "916"),
        ("22K", "22K stamp", "916"),
        ("916", "22 karat", "916"),
        ("18kt", "18 kt", "750"),
        ("KDM", "KDM seal", "KDM"),
        ("916", "no seal", ""),
        ("91.6", "fineness 91.6", ""),
    ],
)
def test_seal(local_db, people, written, said, seal):
    item = DraftItemInput(model_name="chain", seal=written)
    result = draft_of(local_db, SAID.replace("22 karat seal", said), items=[item])
    assert result.items[0].seal == seal


def test_phone_order_needs_no_gold(local_db, people):
    said = SAID + " phone order"
    result = draft_of(local_db, said, phone_order=True)
    assert (result.missing, result.weight, result.fineness, result.touch_type) == ([], 0, 0, None)
    assert draft_of(local_db, SAID, phone_order=True).phone_order is False


def test_a_cut_short_list_says_how_many_there_are(local_db, monkeypatch):
    monkeypatch.setattr("app.services.demo_data.is_demo_database", lambda url: True)
    replace_demo_data(local_db)
    found = shop.list_orders(local_db)
    assert len(found.bills) == shop.MAX_BILLS < found.total_found
    assert found.note == f"{found.total_found} bills found, only the newest 10 listed."
    assert shop.list_orders(local_db, customer_id="nobody").note is None


def test_search_says_when_nobody_is_found(local_db, people):
    assert shop.search_customer(local_db, "Xavier").note == shop.NO_CUSTOMER
    assert shop.search_customer(local_db, "Test").note is None


# --- The demo shop ---


def test_tools_agree_with_the_demo_shop(local_db, monkeypatch):
    monkeypatch.setattr("app.services.demo_data.is_demo_database", lambda url: True)
    replace_demo_data(local_db)
    summary = shop.get_daily_summary(local_db, DAY)
    customers = local_db.scalars(select(Customer)).all()
    assert summary.customers_who_owe == sum(c.total_due >= 0.001 for c in customers)
    for customer in customers:
        dues = shop.get_customer_dues(local_db, customer.id)
        sign = {"customer owes shop": 1, "shop owes customer": -1}
        total = sum(Decimal(b.due.grams) * sign[b.due.who_owes] for b in dues.open_bills)
        assert float(total) == pytest.approx(customer.total_due, abs=0.0015), customer.name
    report = get_loss_report(local_db)
    assert report.enough_bills and report.bills_checked > 30


def test_finished_and_delivered_days(admin, local_db, in_processing):
    ids = in_processing(2)
    finish(admin, ids[:1], 5, 0.5)
    now = shop.shop_day(utcnow())

    def day():
        summary = shop.get_daily_summary(local_db, now)
        [bill] = shop.get_order(local_db, "B-1").bills
        local_db.rollback()
        return summary.bills_finished, summary.bills_delivered, bill.finished_on, bill.delivered_on

    assert day() == (0, 0, None, None)  # one of two items: the bill is not finished
    finish(admin, ids[1:], 5, 0.5)
    assert day() == (1, 0, now, None)
    assert admin.post(f"/orders/{ids[0]}/deliver", json={}).status_code == 200
    assert day() == (1, 0, now, None)
    assert admin.post("/orders/deliver-batch", json={"orderIds": ids[1:]}).status_code == 200
    assert day() == (1, 1, now, now)
    assert shop.get_daily_summary(local_db, now - timedelta(days=1)).bills_finished == 0


def test_the_demo_shop_has_news_every_morning(local_db, monkeypatch):
    monkeypatch.setattr("app.services.demo_data.is_demo_database", lambda url: True)
    for now in (datetime(2026, 12, 16, 20, 47), datetime(2027, 3, 1, 8, 0)):  # night and daytime
        monkeypatch.setattr("app.services.demo_data.utcnow", lambda now=now: now)
        replace_demo_data(local_db)
        yesterday = shop.shop_day(now) - timedelta(days=1)
        summary = shop.get_daily_summary(local_db, yesterday)
        assert summary.bills_received >= 1
        assert summary.bills_finished == 3
        assert summary.bills_delivered == 3
        assert summary.payments >= 1
        loss_report = get_loss_report(local_db, yesterday, yesterday)
        assert [b.bill_no for b in loss_report.unusual_bills] == ["2450"]
        local_db.rollback()


# From a live chat: "half touch 20 ... fitness 92" gave a weight of 20, then of 92.
CHAT = (
    "create a order for name nitesh phone number 124567890 model Lakshmi Ring half touch 20"
    " final weight 19 wastage 0.542 fitness 92"
)


@pytest.mark.parametrize(
    ("field", "value"),
    [("weight", 20), ("weight", 92), ("weight", 0.542), ("fineness", 20), ("touch_value", 92)],
)
def test_a_number_counts_only_with_its_own_label(local_db, people, field, value):
    right = {"weight": None, "fineness": 92, "touch_value": 20} | {field: value}
    result = draft_of(local_db, CHAT, **right)
    # A wrong weight goes; a wrong fineness or touch becomes the number said with its label.
    assert ("gold weight" in result.not_said) == (field == "weight")
    assert (result.fineness, result.touch_value, result.weight) == (92, 20, 21.63)


@pytest.mark.parametrize(
    ("said", "grams"), [("25.5 g", 25.5), ("25.5 gram", 25.5), ("weight 25.5", 25.5)]
)
def test_a_weight_counts_with_grams_or_its_label(local_db, people, said, grams):
    result = draft_of(local_db, f"{SAID}, {said}", weight=grams)
    assert "gold weight" not in result.not_said


def test_misspelt_fineness_is_read_and_final_weight_is_not_the_gold(local_db, people):
    result = draft_of(local_db, CHAT, customer="Test Customer", fineness=None, weight=19)
    assert result.fineness == 92
    assert "gold weight" in result.not_said
    item = draft_of(local_db, CHAT, items=[DraftItemInput(model_name="chain", final_weight=19)])
    assert item.items[0].final_weight == 19


def test_new_customer_only_after_the_user_agrees(local_db, people):
    asked = f"nitesh ku {SAID.split(' ku ', 1)[1]}"
    result = draft_of(local_db, asked, customer="nitesh", new_customer=True)
    assert (result.new_customer, result.not_said) == (None, ["new customer"])
    assert "customer" in result.missing

    result = draft_of(local_db, f"{asked} yes create", customer="nitesh", new_customer=True)
    assert (result.customer, result.new_customer) == (None, "nitesh")
    assert (result.missing, result.problems) == ([], [])
    assert "new customer" in result.next_step

    # An existing customer is never added again.
    result = draft_of(local_db, f"{SAID} yes new", new_customer=True)
    assert (result.customer.name, result.new_customer) == ("Test Customer", None)


def test_a_wrong_number_is_replaced_by_the_one_said_and_not_asked_again(local_db, people):
    # The model sent 92.16; the user said "fineness 92".
    result = draft_of(local_db, fineness=92.16)
    assert result.fineness == 92
    assert (result.not_said, result.missing) == ([], [])


@pytest.mark.parametrize("sent", ["Test Customer ku", "Test Customer-kku", "Test Customer oda"])
def test_a_tamil_case_ending_after_the_name_is_dropped(local_db, people, sent):
    result = draft_of(local_db, customer=sent)
    assert result.customer.name == "Test Customer"
    assert "customer" not in result.not_said


def test_plain_name_keeps_a_name_that_is_only_an_ending():
    from app.ai.shop import plain_name

    assert plain_name("Oda") == "Oda"
    assert plain_name("  Gowri  S ku ") == "Gowri S"
