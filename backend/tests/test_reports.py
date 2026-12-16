from datetime import datetime, timedelta

import pytest
from sqlalchemy import select

from app.models import Customer, DuePayment, Expense, Order
from app.models.base import utcnow
from tests.test_customers import CUSTOMER_KEYS, ORDER_KEYS
from tests.test_orders import FULL_KEYS, finish

THIS_YEAR = utcnow().year


@pytest.fixture
def finished(admin, in_processing):
    """A finished bill of two items, 10 g given. Returns its item ids."""

    def create(token, used, **body):
        ids = in_processing(2, bill_no=f"R-{token}", token_no=token)
        assert finish(admin, ids, used, 0, **body).status_code == 200
        return ids

    return create


def pay(admin, people, order_id, amount):
    body = {
        "customerId": people["customer"], "relatedOrderId": order_id, "amountPaid": amount,
    }  # fmt: skip
    assert admin.post("/due/payment", json=body).status_code == 201


def get(admin, url):
    response = admin.get(url)
    assert response.status_code == 200, response.json()
    return response.json()


def test_due_report_agrees_with_the_bills(admin, people, finished):
    owes, shop_owes, cleared = finished(1, 13), finished(2, 7), finished(3, 8)
    finished(4, 9, goldReturnedImmediately=True)
    finished(5, 10)  # balanced: never had a due
    pay(admin, people, owes[0], 1)
    pay(admin, people, shop_owes[0], 1)
    pay(admin, people, cleared[0], 2)

    rows = {row["tokenNo"]: row for row in get(admin, "/reports/due")["data"]}
    assert {token: (row["originalDue"], row["currentBalance"]) for token, row in rows.items()} == {
        1: (3, 2),
        2: (-3, -2),  # v1 showed -4
        3: (-2, 0),  # v1 showed -4
        4: (-1, 0),  # v1 showed -1
    }
    first = rows[1]
    assert (first["id"], first["totalPaid"], first["customerName"]) == (
        owes[0], 1, "Test Customer",
    )  # fmt: skip
    assert first["lastPaymentDate"] == first["order"]["duePayments"][0]["paidAt"]
    assert set(first["order"]) == FULL_KEYS | {"duePayments"}
    assert set(first["order"]["customer"]) == {"name", "phone", "city", "customerCode"}
    assert rows[4]["lastPaymentDate"] is None

    def tokens(name):
        return {row["tokenNo"] for row in get(admin, f"/reports/due?filter={name}")["data"]}

    assert (tokens("pending"), tokens("cleared")) == ({1, 2}, {3, 4})
    assert admin.get("/reports/due?filter=x").status_code == 400


def test_due_trend(admin, people, finished, local_db):
    owes, shop_owes, old = finished(1, 13), finished(2, 7), finished(3, 15)
    pay(admin, people, owes[0], 1)
    local_db.get(Order, owes[0]).created_at = datetime(THIS_YEAR, 1, 1)
    local_db.get(Order, shop_owes[0]).created_at = datetime(THIS_YEAR, 12, 31, 23, 59, 59, 999000)
    local_db.get(Order, old[0]).created_at = datetime(THIS_YEAR - 1, 12, 31, 23, 59)
    local_db.commit()
    body = get(admin, "/dashboard/due-trend")
    assert [m["month"] for m in body["data"]][::11] == ["Jan", "Dec"]
    assert body["data"][0] == {"month": "Jan", "customersOwe": 2, "shopOwes": 0}
    assert body["data"][11] == {"month": "Dec", "customersOwe": 0, "shopOwes": 3}
    assert (body["totalCustomersOwe"], body["totalShopOwes"]) == (2, 3)
    last_year = get(admin, f"/dashboard/due-trend?year={THIS_YEAR - 1}")
    assert last_year["totalCustomersOwe"] == 5
    assert admin.get("/dashboard/due-trend?year=0").status_code == 400


def test_due_detail(admin, people, finished, local_db):
    ids = finished(1, 13)
    pay(admin, people, ids[0], 1)
    local_db.add(
        DuePayment(
            customer_id=people["customer"],
            previous_due=9,
            amount_paid=7,
            balance_due=2,
            paid_at=utcnow().replace(day=1) - timedelta(days=1),
        )
    )
    local_db.add(Customer(name="Nothing owed"))
    local_db.commit()
    body = get(admin, "/reports/due-detail")
    [customer] = body["data"]
    assert set(customer) == CUSTOMER_KEYS | {"orders", "duePayments"}
    # Only the primary row carries a due.
    [order] = customer["orders"]
    assert (order["id"], order["orderBalance"], order["model"]) == (ids[0], 3, {"name": "Chain"})
    assert [payment["amountPaid"] for payment in customer["duePayments"]] == [1, 7]
    assert body["summary"] == {
        "totalOutstanding": 2,
        "customersWithDue": 1,
        "oldestDue": order["createdAt"],
        "collectedThisMonth": 1,
    }


def test_due_detail_without_dues(admin):
    assert get(admin, "/reports/due-detail") == {
        "data": [],
        "summary": {
            "totalOutstanding": 0,
            "customersWithDue": 0,
            "oldestDue": None,
            "collectedThisMonth": 0,
        },
    }


def test_due_payments(admin, people, finished):
    ids = finished(8, 9)
    admin.post(f"/orders/{ids[0]}/add-weight", json={"amount": 1})  # not linked to the bill
    pay(admin, people, ids[0], 2)
    linked, unlinked = get(admin, "/reports/due-payments")["data"]
    assert (linked["relatedOrder"], linked["amountPaid"]) == ({"tokenNo": 8}, 2)
    assert unlinked["relatedOrder"] is None
    assert linked["customer"] == {"name": "Test Customer", "customerCode": "1"}


def test_delivery_report(admin, people, new_bill, local_db):
    today = utcnow()
    days = {"late": -1, "today": 0, "soon": 3, "none": None, "done": -2}
    ids = new_bill(len(days))
    for order_id, (seal, offset) in zip(ids, days.items(), strict=True):
        order = local_db.get(Order, order_id)
        order.seal = seal
        order.expected_delivery = None if offset is None else today + timedelta(days=offset)
        if seal == "done":
            order.status = "delivered"
    local_db.commit()

    def seals(query=""):
        rows = get(admin, f"/reports/delivery{query}")["data"]
        assert all(set(row) == FULL_KEYS for row in rows)
        return [row["seal"] for row in rows]

    assert seals() == ["done", "late", "today", "soon"]
    assert seals("?overdue=true") == ["late"]
    assert seals(f"?from={today:%Y-%m-%d}&to={today:%Y-%m-%d}") == ["today"]
    assert seals(f"?from={today:%Y-%m-%d}") == ["today", "soon"]
    assert admin.get("/reports/delivery?from=yesterday").status_code == 400


def test_receiving_pending(admin, new_bill, finished):
    waiting = new_bill(2, token_no=9)
    finished(1, 10)
    rows = get(admin, "/reports/receiving-pending")["data"]
    assert [row["id"] for row in rows] == waiting
    assert set(rows[0]) == FULL_KEYS | {"duePayments"}


def test_orders_report(admin, people, new_bill, finished):
    ids = finished(1, 13)
    pay(admin, people, ids[0], 1)
    new_bill(token_no=2, recDate="2020-01-05T10:00:00.000Z")

    def found(query=""):
        return [row["tokenNo"] for row in get(admin, f"/reports{query}")["data"]]

    assert found() == found("?status=all") == [1, 1, 2]
    assert found("?status=completed") == [1, 1]
    assert found("?startDate=2020-01-01&endDate=2020-01-31") == [2]
    assert found("?customerId=nope") == []
    row = get(admin, "/reports?status=completed")["data"][0]
    assert set(row) == ORDER_KEYS | {"customer", "model", "employee", "duePayments"}
    assert set(row["customer"]) == CUSTOMER_KEYS
    assert set(row["duePayments"][0]) == {"amountPaid", "balanceDue", "paidAt", "notes"}


def test_customer_and_employee_totals(admin, people, finished, new_bill, local_db):
    for order_id in finished(1, 10):
        local_db.get(Order, order_id).making_charges = 250
    local_db.commit()
    new_bill(token_no=2)
    [customer] = get(admin, "/reports?type=top-customers")["data"]
    assert (customer["customerId"], customer["_count"], customer["_sum"]) == (
        people["customer"], {"id": 3}, {"makingCharges": 500},
    )  # fmt: skip
    assert set(customer["customer"]) == CUSTOMER_KEYS
    worker, nobody = get(admin, "/reports?type=employee")["data"]
    assert (worker["employee"]["name"], worker["_count"]) == ("Worker", {"id": 2})
    assert (nobody["employeeId"], nobody["employee"], nobody["_count"]) == (None, None, {"id": 1})


def test_monthly(admin, finished, local_db):
    ids = finished(1, 13)
    for order in local_db.scalars(select(Order)):
        order.making_charges = 100
        order.updated_at = datetime(2025, 3, 31, 23, 59, 59, 500000)
    local_db.get(Order, ids[0]).updated_at = datetime(2025, 4, 1)
    local_db.add(Expense(category="Tea", amount=40, date=datetime(2025, 3, 1)))
    local_db.commit()
    data = get(admin, "/reports?type=monthly&year=2025")["data"]
    assert (len(data), data[8]["month"]) == (12, "Sept")
    assert data[2] == {"month": "Mar", "revenue": 100, "expense": 40, "due": 0}
    assert data[3] == {"month": "Apr", "revenue": 100, "expense": 0, "due": 3}
    assert data[0] == {"month": "Jan", "revenue": 0, "expense": 0, "due": 0}
