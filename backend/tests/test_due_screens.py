"""The Due tab, the Due report and the bill must show the same due and the same direction.

The screens' own rules (frontend/lib/order-due.ts) run in Node on real answers of this API.
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from tests.test_orders import finish, total_due

pytestmark = pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
SCRIPT = Path(__file__).with_name("screen_due.mjs")


def screen(*calls: tuple) -> list:
    """Run functions of order-due.ts: screen(("billDue", items), ...)."""
    done = subprocess.run(
        ["node", "--experimental-strip-types", "--no-warnings", str(SCRIPT)],
        input=json.dumps([{"fn": name, "args": args} for name, *args in calls]),
        capture_output=True,
        encoding="utf-8",
    )
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


@pytest.fixture
def bill(admin, in_processing):
    """A finished bill with the given due: 10 g given, the rest is in the weights."""

    def create(token, due, items=1, **body):
        ids = in_processing(items, bill_no=f"S-{token}", token_no=token)
        assert finish(admin, ids, 10 + due, 0, **body).status_code == 200
        return ids

    return create


@pytest.fixture
def pay(admin, people):
    def send(order_id, amount):
        body = {"customerId": people["customer"], "relatedOrderId": order_id}
        return admin.post("/due/payment", json=body | {"amountPaid": amount})

    return send


@pytest.fixture
def shown(admin, people, local_db):
    """{token: (grams, side)} of every bill. Fails if two screens differ."""

    def look() -> dict:
        customer = people["customer"]
        rows = admin.get(f"/customers/{customer}/orders").json()
        report = {r["tokenNo"]: r for r in admin.get("/reports/due").json()["data"]}
        bills: dict[int, list] = {}
        for row in rows:
            bills.setdefault(row["tokenNo"], []).append(row)
        result, due_sum = {}, 0
        for token, items in bills.items():
            on_bill, tab, paid = screen(
                ("billDue", items), ("getOrderCurrentDue", items), ("dueTimeline", items[0])
            )
            side = "clear" if tab["settled"] else "customer" if tab["remaining"] > 0 else "shop"
            due_tab = (f"{abs(tab['remaining']):.3f}", side)
            assert (on_bill["grams"], on_bill["side"]) == due_tab, f"bill {token}"
            if token in report:
                row = report[token]
                [on_report, steps] = screen(
                    ("describeDue", row["currentBalance"]), ("dueTimeline", row["order"])
                )
                assert (on_report["grams"], on_report["side"]) == due_tab, f"report {token}"
                if steps["steps"]:
                    last = steps["steps"][-1]["due"]
                    assert last == pytest.approx(tab["remaining"]), f"timeline {token}"
            else:
                assert side == "clear", f"bill {token} is missing in the report"
            result[token], due_sum = due_tab, due_sum + tab["remaining"]
        assert due_sum == pytest.approx(total_due(local_db)), "bills and total differ"
        return result

    return look


@pytest.fixture
def overpaid(bill, pay):
    """The reported case: dues of 1.19 and 1.74, then 1 g, 0.5 g and 20 g come in."""
    first, other = bill(81, 1.19, items=2), bill(43, 1.74)
    for order_id, grams in [(first[0], 1), (other[0], 0.5), (first[0], 20)]:
        assert pay(order_id, grams).status_code == 201
    return first[0], other[0]


def test_due_report_shows_the_direction(admin, overpaid):
    [row] = [r for r in admin.get("/reports/due").json()["data"] if r["tokenNo"] == 81]
    assert row["currentBalance"] == pytest.approx(-19.81)
    [shown] = screen(("describeDue", row["currentBalance"]))
    assert (shown["grams"], shown["side"]) == ("19.810", "shop")


def test_bill_shows_what_is_left_after_an_overpayment(admin, overpaid):
    rows = admin.get("/orders/bill-group?billNo=S-81&tokenNo=81").json()["items"]
    [shown] = screen(("billDue", rows))
    assert (shown["grams"], shown["side"]) == ("19.810", "shop")


def test_bill_shows_the_real_total_of_the_customer(admin, overpaid, pay, new_bill):
    """Regression: every bill said "Previous Due 0", so its Total Due left out the other bills."""

    def totals(token):
        rows = admin.get(f"/orders/bill-group?billNo=S-{token}&tokenNo={token}").json()["items"]
        [shown] = screen(("customerTotals", rows))
        return shown["previous"], shown["total"]

    # Bill 81: the shop owes 19.81. Bill 43: the customer owes 1.24.
    assert totals(81) == pytest.approx((1.24, -18.57))
    assert totals(43) == pytest.approx((-19.81, -18.57))
    # A bill still in work adds nothing yet: everything is from before.
    new_bill(items=2, bill_no="S-44", token_no=44)
    assert totals(44) == pytest.approx((-18.57, -18.57))
    assert pay(overpaid[0], 18.57).status_code == 201
    assert totals(81) == pytest.approx((1.24, 0))
    assert screen(("customerTotals", [{"customer": None}])) == [None]


def test_timeline_goes_below_zero(admin, overpaid):
    [row] = [r for r in admin.get("/reports/due").json()["data"] if r["tokenNo"] == 81]
    [timeline] = screen(("dueTimeline", row["order"]))
    assert [step["due"] for step in timeline["steps"]] == pytest.approx([0.19, -19.81])


@pytest.mark.parametrize(
    ("case", "problem"),
    [
        # The reported case: no bill picked, then the bill picked.
        ({"totalDue": -18.57, "amount": 20}, "You can't return more than 18.570 g"),
        (
            {"totalDue": -18.57, "bill": -19.81, "amount": 20},
            "You can't return more than 18.570 g",
        ),
        (
            {"totalDue": 2, "bill": -3, "amount": 4},
            "You can't return more than 3.000 g on this bill",
        ),
        ({"totalDue": -18.57, "bill": -19.81, "amount": 18.57}, None),
        ({"totalDue": -18.57, "bill": 1.24, "amount": 1.24}, None),
        ({"totalDue": 3, "bill": 3, "amount": 5}, None),  # customers may bring more gold
    ],
)
def test_form_refuses_returning_too_much(case, problem):
    [check] = screen(("checkPayment", case))
    assert check["problem"] == problem


def test_server_refuses_returning_too_much(overpaid, pay, local_db):
    refused = pay(overpaid[0], 20)
    assert (refused.status_code, refused.json()) == (
        400,
        {"error": "You can't return more than 18.570 g"},
    )
    # More than the customer is owed in total, although this bill alone would allow it.
    assert pay(overpaid[0], 19).status_code == 400
    assert total_due(local_db) == pytest.approx(-18.57)
    assert pay(overpaid[0], 18.57).status_code == 201
    assert total_due(local_db) == 0


def test_every_screen_shows_the_same_due(admin, bill, pay, shown):
    """Regression: after every kind of change, all screens agree on grams and direction."""
    a, b, c = bill(1, 1.19, items=2), bill(2, 1.74), bill(3, -3, items=2)
    bill(4, -2, goldReturnedImmediately=True)
    bill(5, 0)
    start = {1: ("1.190", "customer"), 2: ("1.740", "customer"), 3: ("3.000", "shop")}
    clear = {4: ("0.000", "clear"), 5: ("0.000", "clear")}
    assert shown() == start | clear

    def add_gold(order_id, grams):
        return admin.post(f"/orders/{order_id}/add-weight", json={"amount": grams})

    for send, order_id, grams, token, expected in [
        (pay, a[0], 1, 1, ("0.190", "customer")),
        (pay, b[0], 0.5, 2, ("1.240", "customer")),
        (pay, a[0], 20, 1, ("19.810", "shop")),
        (pay, c[1], 1, 3, ("2.000", "shop")),
        (pay, a[0], 5, 1, ("14.810", "shop")),
        (add_gold, a[0], 0.5, 1, ("15.310", "shop")),
        (pay, b[0], 1.24, 2, ("0.000", "clear")),
        (pay, c[0], 2, 3, ("0.000", "clear")),
        (add_gold, c[0], 1, 3, ("1.000", "shop")),
    ]:
        assert send(order_id, grams).status_code < 300, (token, grams)
        assert shown()[token] == expected
    # Deleting one item, also the main one, must not change the due of the bill.
    assert admin.delete(f"/orders/{a[0]}").status_code == 200
    assert shown()[1] == ("15.310", "shop")
    assert admin.delete(f"/orders/{a[1]}").status_code == 200
    assert 1 not in shown()


def test_history_of_an_overpaid_bill_adds_up(admin, overpaid, pay):
    """Gold returned later must not change what the history says about earlier payments."""
    assert pay(overpaid[0], 5).status_code == 201
    [row] = [r for r in admin.get("/reports/due").json()["data"] if r["tokenNo"] == 81]
    assert row["originalDue"] == pytest.approx(1.19)
    [timeline] = screen(("dueTimeline", row["order"]))
    assert [(step["amountPaid"], step["byShop"]) for step in timeline["steps"]] == [
        (1, False),
        (20, False),
        (5, True),
    ]
    assert [step["due"] for step in timeline["steps"]] == pytest.approx([0.19, -19.81, -14.81])
