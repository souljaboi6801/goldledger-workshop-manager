"""Golden test: whole order flows must end with the same numbers as the v1 app.

fixtures/order_flows.json and due_flows.json were recorded by running v1's own API routes
on a local Postgres with generated data. "bug" marks flows where v1 is wrong
(docs/known-issues-v1.md); for those, CORRECT holds the right result.
"""

import json
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import ActivityLog, Customer, DuePayment, Employee, Model, Order
from app.schemas.orders import DuePaymentOut, OrderOut
from app.services.bills import DONE
from app.services.due import live_due

FIXTURES = Path(__file__).parent / "fixtures"
FLOWS, DUE_FLOWS = (
    json.loads((FIXTURES / name).read_text(encoding="utf-8"))
    for name in ("order_flows.json", "due_flows.json")
)

# flow: (customer's due, due shown on the bill)
CORRECT = {
    "add weight on the second item before finishing": (0, 0),
    "add weight on the second item after finishing": (2, 2),
    "add weight on a finished item of an unfinished bill": (0, 0),
    "delete the primary item": (3, 3),
    "delete the row that holds a batch's weight": (2, 2),
    "add weight when the shop owes": (-3, -3),
    "delete the last unfinished item": (2.5, 2.5),
    "edit the given weight on the second item": (0, 0),
    # Weight added while the shop owed: v1's customer total is right, its bill is not.
    "random 1": (-70.697, -68.104),
    "random 5": (-2.33, -1.239),  # excess gold had been returned at delivery
    "random 11": (-4.007, -1.801),
    "random 14": (-28.153, -24.546),
    "random 25": (-3.608, -8.553),
}


def run(admin, local_db, flow) -> dict:
    """Play the flow through the API and collect the same things as the v1 recording."""
    customer = Customer(name="Test Customer", total_due=flow["startDue"])
    model, employee = Model(name="Chain"), Employee(name="Worker", role="Polish")
    local_db.add_all([customer, model, employee])
    local_db.commit()
    names = {"customer": customer.id, "model": model.id, "employee": employee.id, "n": "1"}
    ids, answers = [], []

    def fill(text: str) -> str:
        for name, value in names.items():
            text = text.replace(f"{{{name}}}", value)
        return text

    for method, path, body in flow["steps"]:
        payload = json.loads(fill(json.dumps(body))) if body else None
        response = admin.request(method, fill(path), json=payload)
        assert response.status_code < 400, (path, response.json())
        answer = response.json()
        if "orders" in answer:
            ids += [order["id"] for order in answer["orders"]]
            names |= {str(i): order_id for i, order_id in enumerate(ids)}
        answers.append(answer)

    local_db.expire_all()
    payments = local_db.scalars(select(DuePayment).order_by(DuePayment.id))
    orders = local_db.scalars(select(Order).order_by(Order.id)).all()
    return {
        "answers": answers,
        "totalDue": local_db.get(Customer, customer.id).total_due,
        "billDue": float(live_due(orders[0])) if orders else None,
        "rowDues": [float(live_due(order)) for order in orders],
        "items": {
            str(ids.index(order.id)): OrderOut.model_validate(order).model_dump(by_alias=True)
            for order in orders
        },
        "payments": [
            DuePaymentOut.model_validate(p).model_dump(by_alias=True)
            | {"item": ids.index(p.related_order_id) if p.related_order_id else None}
            for p in payments
        ],
        "logs": [
            {"action": log.action, "description": log.description, "metadata": log.metadata_}
            for log in local_db.scalars(select(ActivityLog).order_by(ActivityLog.id))
        ],
    }


def assert_same(ours, v1, path="") -> None:
    """Everything v1 recorded must be in our result. Weights may differ by float noise."""
    if isinstance(v1, dict):
        for key, value in v1.items():
            assert_same(ours.get(key), value, f"{path}.{key}")
    elif isinstance(v1, list):
        assert len(ours) == len(v1), path
        for i, value in enumerate(v1):
            assert_same(ours[i], value, f"{path}[{i}]")
    elif isinstance(v1, float | int) and not isinstance(v1, bool):
        assert ours == pytest.approx(v1, abs=1e-9), path
    elif path.endswith((".billNo", ".description")):
        # v1 played all flows in one database, so its bill numbers carry the flow number.
        assert ours.split("-")[0] == v1.split("-")[0], path
    else:
        assert ours == v1, path


@pytest.mark.parametrize("flow", FLOWS, ids=lambda flow: flow["name"])
def test_flow_ends_like_v1(admin, local_db, flow):
    result, v1 = run(admin, local_db, flow), flow["v1"]
    if not flow["bug"]:
        if any("add-weight" in path for _, path, _ in flow["steps"]):
            # v1 put the new given weight on the primary row only. Now every row has it.
            for item in v1["items"].values():
                item["weight"] = v1["items"]["0"]["weight"]
        assert_same(result, v1)
        return
    total, bill = CORRECT[flow["name"]]
    assert (result["totalDue"], result["billDue"]) == pytest.approx((total, bill))
    first = v1["items"][min(v1["items"])]
    paid = sum(p["amountPaid"] for p in v1["payments"] if str(p["item"]) == min(v1["items"]))
    anchor = first["originalBalance"] or 0
    v1_bill = anchor - paid if anchor > 0 else anchor + paid
    if first["goldReturnedImmediately"]:
        v1_bill = 0
    assert (v1["totalDue"], v1_bill) != pytest.approx((total, bill)), "v1 was not wrong here"


def test_every_known_bug_is_recorded():
    assert {flow["name"] for flow in FLOWS if flow["bug"]} == set(CORRECT)


# v1 took the direction of a payment from the customer's total. Now the bill decides.
# flow: (customer's due, due of each order row)
CORRECT_PAYMENTS = {
    "overpaid, then the shop returns the rest": (0, [0]),
    "return booked on the bill the customer owes": (-2, [-3, 1]),
    "payment booked on the bill the shop owes": (5, [0, 5]),
}


@pytest.mark.parametrize("flow", DUE_FLOWS, ids=lambda flow: flow["name"])
def test_payment_flow_ends_like_v1(admin, local_db, flow):
    result, v1 = run(admin, local_db, flow), flow["v1"]
    if flow["bug"]:
        total, dues = CORRECT_PAYMENTS[flow["name"]]
        assert result["totalDue"] == pytest.approx(total)
        assert result["rowDues"] == pytest.approx(dues)
        assert flow["startDue"] + sum(dues) == total, "bills and total must agree"
        return
    # The report is compared in test_reports.py: v1's was wrong when the shop owed.
    assert_same(result, {key: value for key, value in v1.items() if key != "report"})


def test_every_payment_bug_is_recorded():
    assert {flow["name"] for flow in DUE_FLOWS if flow["bug"]} == set(CORRECT_PAYMENTS)


@pytest.mark.db
def test_every_customers_due_equals_their_bills(db_conn):
    """On the demo data: the stored total is the sum of the dues Python works out."""
    with Session(db_conn) as db:
        customers = db.scalars(
            select(Customer).options(selectinload(Customer.orders).selectinload(Order.due_payments))
        ).all()
        assert customers, "no customers found: seed the demo data first"
        wrong = {
            customer.id: customer.total_due
            for customer in customers
            if float(sum(live_due(o) for o in customer.orders if o.status in DONE))
            != pytest.approx(customer.total_due, abs=1e-6)
        }
        assert wrong == {}
