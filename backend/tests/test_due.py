import pytest
from sqlalchemy import select

from app.models import ActivityLog, Customer, DuePayment, Order
from app.services import bills
from app.services.due import live_due
from tests.test_customers import CUSTOMER_KEYS
from tests.test_orders import at_the_same_time, finish, total_due

PAYMENT_KEYS = {
    "id", "customerId", "relatedOrderId", "previousDue", "amountPaid", "balanceDue",
    "notes", "paidAt",
}  # fmt: skip


@pytest.fixture
def pay(admin, people):
    def send(order_id, amount, **body):
        body = {
            "customerId": people["customer"], "relatedOrderId": order_id, "amountPaid": amount,
        } | body  # fmt: skip
        return admin.post("/due/payment", json=body)

    return send


def bill_due(db, order_id) -> float:
    db.expire_all()
    return float(live_due(db.get(Order, order_id)))


def test_payment(admin, people, in_processing, pay):
    [order_id] = in_processing()
    finish(admin, [order_id])
    answer = pay(order_id, 1.25, notes=" coin ")
    assert answer.status_code == 201
    body = answer.json()
    assert set(body["data"]) == PAYMENT_KEYS
    assert body["data"]["notes"] == "coin"
    assert (body["newTotalDue"], body["whatsapp"], body["customerName"]) == (
        1.75, "blocked", "Test Customer",
    )  # fmt: skip
    [listed] = admin.get(f"/due/payment?customerId={people['customer']}").json()["data"]
    assert set(listed) == PAYMENT_KEYS | {"customer"}
    assert set(listed["customer"]) == CUSTOMER_KEYS
    assert admin.get("/due/payment?customerId=nope").json() == {"data": []}
    assert len(admin.get("/due/payment").json()["data"]) == 1


def test_payment_on_any_item_goes_to_the_bill(admin, in_processing, pay, local_db):
    ids = in_processing(2)
    finish(admin, ids)
    assert pay(ids[1], 1).json()["data"]["relatedOrderId"] == ids[0]
    assert bill_due(local_db, ids[0]) == total_due(local_db) == 2


def test_shop_returns_gold(admin, people, in_processing, pay, local_db):
    [order_id] = in_processing()
    finish(admin, [order_id], 6.5, 0.5)
    # The shop cannot return more than it owes. Nothing is saved.
    refused = pay(order_id, 5)
    assert (refused.status_code, refused.json()) == (
        400, {"error": "You can't return more than 3.000 g"},
    )  # fmt: skip
    assert (total_due(local_db), local_db.scalars(select(DuePayment)).all()) == (-3, [])
    body = pay(order_id, 3, goldReturned=True).json()
    assert (body["newTotalDue"], bill_due(local_db, order_id)) == (0, 0)
    assert body["data"]["notes"] == "Gold returned to customer by shop"
    log = local_db.scalar(select(ActivityLog).where(ActivityLog.action == "gold_returned"))
    assert (log.entity_id, log.metadata_["amountReturned"]) == (people["customer"], 3)


def test_gold_can_go_back_and_forth(admin, in_processing, pay, local_db):
    """Whatever the order of payments, the bill and the customer's total stay equal."""
    [order_id] = in_processing()
    finish(admin, [order_id], 10.5, 0.5)
    for grams, left in [(3, -2), (0.5, -1.5), (1.5, 0)]:
        assert pay(order_id, grams).status_code == 201
        assert bill_due(local_db, order_id) == total_due(local_db) == left
    assert pay(order_id, 1).status_code == 409
    for grams, left in [(2, -2), (0.7, -2.7)]:
        admin.post(f"/orders/{order_id}/add-weight", json={"amount": grams})
        assert bill_due(local_db, order_id) == total_due(local_db) == left
    assert pay(order_id, 2.7).status_code == 201
    assert bill_due(local_db, order_id) == total_due(local_db) == 0


def test_payment_is_refused(admin, people, in_processing, pay, local_db):
    [open_order] = in_processing(bill_no="A", token_no=1)
    assert pay(open_order, 1).status_code == 409
    [order_id] = in_processing(bill_no="B", token_no=2)
    finish(admin, [order_id])
    other = Customer(name="Other")
    local_db.add(other)
    local_db.commit()
    assert pay(order_id, 1, customerId=other.id).status_code == 400
    assert pay("nope", 1).status_code == 404
    for body in ({"amountPaid": 0}, {"amountPaid": -1}, {"relatedOrderId": None}):
        assert pay(order_id, 1, **body).status_code == 400
    # The screen showed "shop returns gold", but the customer owes on this bill.
    assert pay(order_id, 1, goldReturned=True).status_code == 409
    assert total_due(local_db) == 3


def test_payments_at_once_all_count(admin, people, in_processing, local_engine, local_db):
    orders = [in_processing(bill_no=f"B-{n}", token_no=n + 1)[0] for n in range(4)]
    for order_id in orders:
        finish(admin, [order_id])

    def job(order_id):
        return lambda db: bills.record_payment(
            db, customer_id=people["customer"], order_id=order_id, amount=1, notes=""
        )

    results = at_the_same_time(local_engine, *[job(order_id) for order_id in orders * 2])
    assert not [result for result in results if isinstance(result, Exception)]
    assert total_due(local_db) == 4
    assert [bill_due(local_db, order_id) for order_id in orders] == [1] * 4


def test_returning_the_same_gold_twice_at_once(
    admin, people, in_processing, local_engine, local_db
):
    [order_id] = in_processing()
    finish(admin, [order_id], 8.5, 0.5)

    def job(db):
        bills.record_payment(
            db, customer_id=people["customer"], order_id=order_id, amount=1, notes=""
        )

    results = at_the_same_time(local_engine, job, job)
    assert sorted(getattr(result, "status_code", 200) for result in results) == [200, 409]
    assert total_due(local_db) == 0
