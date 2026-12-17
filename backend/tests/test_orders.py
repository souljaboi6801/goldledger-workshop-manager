import itertools
from datetime import datetime, timedelta
from threading import Barrier, Thread

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ActivityLog, Customer, DuePayment, Order
from app.services import bills
from tests.test_customers import CUSTOMER_KEYS, ORDER_KEYS

FULL_KEYS = ORDER_KEYS | {"customer", "model", "employee"}


def finish(admin, ids, weight=12.5, wastage=0.5, **body):
    return admin.post(
        "/orders/complete-batch",
        json={"orderIds": ids, "finishedWeight": weight, "wastage": wastage} | body,
    )


def total_due(db) -> float:
    db.expire_all()
    return db.scalar(select(Customer.total_due))


def at_the_same_time(engine, *jobs):
    """Run each job in its own transaction, started together. Returns results or errors."""
    barrier, results = Barrier(len(jobs)), [None] * len(jobs)

    def run(i, job):
        try:
            with Session(engine) as db:
                barrier.wait()
                results[i] = job(db)
                db.commit()
        except Exception as exc:
            results[i] = exc

    threads = [Thread(target=run, args=pair) for pair in enumerate(jobs)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    return results


# --- Creating a bill ---


def test_create_saves_every_field(admin, people):
    item = {
        "modelId": people["model"],
        "weight": 10.01,
        "fineness": 91.6,
        "touchValue": 9.21,
        "touchType": "purity",
        "customPurity": 99.7,
        "length": "12.5+12.5",
        "lengthUnit": "Steel Size",
        "clip": "S",
        "seal": "916",
        "finalWeight": 9.5,
        "wastage": 0.4,
        "makingCharges": 500,
        "phoneOrder": True,
        "remarks": "",
        "expectedDelivery": "2026-12-20",
    }
    body = {
        "customerId": people["customer"],
        "tokenNo": 5,
        "billNo": " B-5 ",
        "contactNo": "9000000001",
        "recDate": "2026-12-16T05:39:16.865Z",
        "weightRemarks": "old chain",
        "items": [item, {"touchType": "full", "modelId": ""}],
    }
    answer = admin.post("/orders/bulk-submit", json=body).json()
    assert (answer["success"], answer["count"], answer["whatsapp"]) == (True, 2, "blocked")
    first, second = answer["orders"]
    assert set(first) == ORDER_KEYS
    for key, value in (item | {"remarks": None}).items():
        assert first[key] == ("2026-12-20T00:00:00.000Z" if key == "expectedDelivery" else value)
    assert (first["billNo"], first["status"], first["touchMode"]) == ("B-5", "pending", None)
    assert first["recDate"] == body["recDate"]
    assert first["weightRemarks"] == second["weightRemarks"] == "old chain"
    assert (second["touchMode"], second["modelId"]) == ("full", None)
    assert first["id"] < second["id"]


@pytest.mark.parametrize(
    "bad",
    [
        {"items": []},
        {"billNo": "  "},
        {"tokenNo": 0},
        {"customerId": ""},
        {"items": [{"weight": -1}]},
        {"items": [{"touchType": "other"}]},
    ],
)
def test_invalid_bill_is_rejected(admin, people, bad):
    body = {"customerId": people["customer"], "tokenNo": 1, "billNo": "B", "items": [{}]}
    assert admin.post("/orders/bulk-submit", json=body | bad).status_code == 400


def test_unknown_customer_or_model(admin, people, local_db):
    body = {"customerId": "nope", "tokenNo": 1, "billNo": "B", "items": [{}]}
    assert admin.post("/orders/bulk-submit", json=body).status_code == 404
    body |= {"customerId": people["customer"], "items": [{}, {"modelId": "nope"}]}
    response = admin.post("/orders/bulk-submit", json=body)
    assert (response.status_code, response.json()["error"]) == (409, "This model no longer exists")
    assert local_db.scalars(select(Order)).all() == []


def test_a_bill_number_is_used_once(admin, people, new_bill):
    new_bill(bill_no="B-1")
    body = {"customerId": people["customer"], "tokenNo": 2, "billNo": "B-1 ", "items": [{}]}
    response = admin.post("/orders/bulk-submit", json=body)
    assert response.status_code == 409
    assert response.json() == {"error": "Bill number already used for Test Customer"}


def test_next_token_and_check_bill(admin, new_bill):
    assert admin.get("/orders/next-token").json() == {"nextToken": 1}
    [order_id] = new_bill(token_no=41)
    assert admin.get("/orders/next-token").json() == {"nextToken": 42}

    def check(**params):
        return admin.get("/orders/check-bill", params=params).json()

    free = {"exists": False, "customerName": None}
    assert check(billNo=" B-1 ") == {"exists": True, "customerName": "Test Customer"}
    assert check(billNo="B-1", excludeId=order_id) == free
    assert check(billNo="B-2") == check(billNo="") == check() == free


# --- Lists ---


def test_lists_show_orders_at_their_stage(admin, in_processing, new_bill):
    waiting = new_bill(2, bill_no="B-1", token_no=1)
    working = in_processing(2, bill_no="B-2", token_no=2)
    admin.post("/orders/confirm-processing", json={"ids": [working[0], *waiting]})
    finished = in_processing(bill_no="B-3", token_no=3)
    finish(admin, finished)

    def listed(url):
        rows = admin.get(f"/orders{url}").json()["data"]
        assert all(set(row) == FULL_KEYS and set(row["customer"]) == CUSTOMER_KEYS for row in rows)
        return [row["id"] for row in rows]

    assert listed("") == finished + working + waiting
    assert listed("?status=pending") == waiting
    assert listed("?search=TEST") == finished + working + waiting
    assert listed("?search=%25") == []
    assert listed("/processing") == working
    # Orders that are not in processing cannot be confirmed.
    assert listed("/processing?confirmed=true") == [working[0]]
    assert listed("/processing?confirmed=false") == [working[1]]
    assert listed("/completed-status") == finished


def test_bill_group(admin, in_processing):
    ids = in_processing(2, bill_no="A/1 b", token_no=7)
    finish(admin, ids)
    admin.post(f"/orders/{ids[0]}/add-weight", json={"amount": 1})
    items = admin.get("/orders/bill-group?billNo=A%2F1%20b&tokenNo=7").json()["items"]
    assert [item["id"] for item in items] == ids
    assert set(items[0]) == FULL_KEYS | {"duePayments"}
    assert set(items[0]["duePayments"][0]) == {
        "id", "customerId", "relatedOrderId", "previousDue", "amountPaid", "balanceDue",
        "notes", "paidAt",
    }  # fmt: skip
    assert admin.get("/orders/bill-group?billNo=A&tokenNo=7").status_code == 404
    assert admin.get("/orders/bill-group?billNo=A").status_code == 400


def test_history(admin, in_processing, new_bill, local_db):
    ids = {}
    for token, day in ((11, 1), (12, 2)):
        bill_no = f"H-{token}"
        ids[token] = in_processing(bill_no=bill_no, token_no=token)
        finish(admin, ids[token])
        local_db.get(Order, ids[token][0]).created_at = datetime(2026, 1, day, 23, 59)
    local_db.commit()
    new_bill(bill_no="H-unfinished", token_no=13)

    def found(**params):
        rows = admin.get("/orders/history", params=params).json()["data"]
        return [row["tokenNo"] for row in rows]

    assert found() == found(search="test") == found(search=" ") == [12, 11]
    assert found(search="11") == found(search="h-11") == found(to="2026-01-01") == [11]
    assert found(**{"from": "2026-01-02", "to": "2026-01-02"}) == [12]
    assert found(search="99999999999999") == []
    row = admin.get("/orders/history").json()["data"][0]
    assert set(row) == FULL_KEYS | {"duePayments"}
    assert set(row["customer"]) == {"id", "name", "city", "phone", "customerCode", "totalDue"}
    assert set(row["model"]) == {"id", "name"}


# --- Stages ---


def test_a_finished_order_cannot_go_back_to_processing(admin, people, in_processing, local_db):
    """Otherwise an old Pending tab could get its due counted twice."""
    ids = in_processing()
    finish(admin, ids)
    url = f"/orders/{ids[0]}/assign"
    assert admin.post(url, json={"employeeId": people["employee"]}).status_code == 409
    assert admin.post(url, json={"employeeId": "nope"}).status_code == 404
    assert finish(admin, ids).status_code == 409
    assert total_due(local_db) == 3


def test_batch_must_be_one_bill(admin, in_processing):
    a = in_processing(bill_no="A", token_no=1)
    b = in_processing(bill_no="B", token_no=2)
    assert finish(admin, a + b).status_code == 400
    assert finish(admin, [*a, "nope"]).status_code == 400
    assert finish(admin, ["nope"]).status_code == 404
    assert finish(admin, a * 2).json()["count"] == 1


def test_only_finished_orders_are_delivered(admin, in_processing):
    ids = in_processing(2)
    assert admin.post(f"/orders/{ids[0]}/deliver", json={}).status_code == 409
    assert admin.post("/orders/deliver-batch", json={"orderIds": ids}).status_code == 409
    finish(admin, ids[:1])
    first = admin.post("/orders/deliver-batch", json={"orderIds": ids[:1]}).json()
    assert first == {
        "delivered": 1, "isFinal": False, "whatsapp": "blocked", "customerName": "Test Customer",
    }  # fmt: skip
    finish(admin, ids[1:])
    last = admin.post(f"/orders/{ids[1]}/deliver", json={"givenWeight": 10}).json()["data"]
    assert (last["status"], last["givenWeight"]) == ("delivered", 10)


# --- Editing ---


def test_update_ignores_fields_that_would_break_the_due(admin, new_bill):
    [order_id] = new_bill()
    body = {
        "weight": 11,
        "expectedDelivery": "",
        "modelId": "",
        "status": "completed",
        "orderBalance": 5,
        "originalBalance": 5,
        "finishedWeight": 5,
        "billNo": "X",
    }
    updated = admin.put(f"/orders/{order_id}", json=body).json()["data"]
    assert (updated["weight"], updated["status"], updated["billNo"]) == (11, "pending", "B-1")
    assert (updated["orderBalance"], updated["finishedWeight"]) == (0, None)
    assert updated["model"]["name"] == "Chain"


def test_rename_moves_the_whole_bill(admin, new_bill):
    ids = new_bill(2, bill_no="A", token_no=1)
    new_bill(bill_no="B", token_no=2)
    url = f"/orders/{ids[1]}/edit"
    assert admin.patch(url, json={"billNo": "B"}).status_code == 409
    # Saving with the same number is not a rename.
    assert admin.patch(url, json={"billNo": "A", "length": "9"}).status_code == 200
    answer = admin.patch(url, json={"billNo": " C "}).json()
    assert (answer["data"]["billNo"], answer["whatsapp"]) == ("C", "blocked")
    items = admin.get("/orders/bill-group?billNo=C&tokenNo=1").json()["items"]
    assert [item["id"] for item in items] == ids


def test_edit_can_clear_fields(admin, in_processing):
    [order_id] = in_processing()
    body = {"modelId": None, "employeeId": None, "expectedDelivery": None, "remarks": None}
    data = admin.patch(f"/orders/{order_id}/edit", json=body).json()["data"]
    assert [data[key] for key in body] == [None] * 4
    confirmed = {"processingConfirmed": True}
    data = admin.patch(f"/orders/{order_id}/edit", json=confirmed).json()["data"]
    assert data["processingConfirmedAt"] is not None


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("PUT", "", {}),
        ("DELETE", "", None),
        ("PATCH", "/edit", {}),
        ("POST", "/add-weight", {"amount": 1}),
        ("POST", "/complete", {"finishedWeight": 1, "wastage": 0}),
        ("POST", "/deliver", {}),
    ],
)
def test_unknown_order_is_404(admin, method, path, body):
    response = admin.request(method, f"/orders/nope{path}", json=body)
    assert (response.status_code, response.json()) == (404, {"error": "Order not found"})


# --- Bill rules ---


def test_primary_is_the_lowest_id_even_if_created_last(admin, people, in_processing, local_db):
    """Two instances can hand out ids out of order. All reads must still agree."""
    ids = in_processing(2)
    late = Order(
        id="c0000",
        token_no=1,
        bill_no="B-1",
        contact_no="",
        customer_id=people["customer"],
        weight=10,
        status="processing",
    )
    local_db.add(late)
    local_db.commit()
    finish(admin, [*ids, late.id])
    items = admin.get("/orders/bill-group?billNo=B-1&tokenNo=1").json()["items"]
    assert [(item["id"], item["orderBalance"]) for item in items] == [
        ("c0000", 3), (ids[0], 0), (ids[1], 0),
    ]  # fmt: skip
    admin.post(f"/orders/{ids[1]}/add-weight", json={"amount": 1})
    assert local_db.scalar(select(DuePayment.related_order_id)) == "c0000"


def test_delete_moves_payments_and_keeps_the_log(admin, in_processing, local_db):
    ids = in_processing(2)
    finish(admin, ids)
    admin.post(f"/orders/{ids[0]}/add-weight", json={"amount": 1})
    answer = admin.delete(f"/orders/{ids[0]}").json()
    assert answer == {"message": "Deleted", "customerDueBefore": 2, "customerDueAfter": 2}
    assert local_db.scalar(select(DuePayment.related_order_id)) == ids[1]
    log = local_db.scalar(select(ActivityLog).where(ActivityLog.action == "deleted"))
    assert set(log.metadata_["deletedOrderSnapshot"]) == ORDER_KEYS | {"model"}
    assert log.metadata_["deletedOrderSnapshot"]["orderBalance"] == 3
    assert log.metadata_["figuresMovedTo"] == ids[1]
    # The last item takes the bill's due and payments with it.
    answer = admin.delete(f"/orders/{ids[1]}").json()
    assert (answer["customerDueBefore"], answer["customerDueAfter"]) == (2, 0)
    assert local_db.scalars(select(DuePayment)).all() == []


def test_only_finished_item_cannot_be_deleted_first(admin, in_processing):
    ids = in_processing(2)
    finish(admin, ids[:1])
    assert admin.delete(f"/orders/{ids[0]}").status_code == 409
    assert admin.delete(f"/orders/{ids[1]}").status_code == 200
    assert admin.delete(f"/orders/{ids[0]}").status_code == 200


def bill_rows(admin):
    return admin.get("/orders/bill-group?billNo=B-1&tokenNo=1").json()["items"]


def test_gold_added_when_the_shop_owes_stays_owed(admin, in_processing, local_db):
    """Then repaying it and deleting the bill must bring the customer back to zero."""
    ids = in_processing()
    finish(admin, ids, 8.5, 0.5)
    admin.post(f"/orders/{ids[0]}/add-weight", json={"amount": 2, "note": "coin"})
    [row] = bill_rows(admin)
    assert (row["weight"], row["orderBalance"], row["originalBalance"]) == (12, -3, -3)
    assert row["duePayments"] == []
    payment = local_db.scalars(select(DuePayment)).one()
    assert (payment.amount_paid, payment.previous_due, payment.balance_due) == (2, -1, -3)
    assert payment.notes == "coin (added after completion via Edit Orders (Bill B-1))"
    assert admin.delete(f"/orders/{ids[0]}").json()["customerDueAfter"] == 0
    # The record of what the customer brought is kept.
    assert len(local_db.scalars(select(DuePayment)).all()) == 1


def test_gold_added_to_a_balanced_bill(admin, in_processing, local_db):
    """The balance fixed at completion decides, not one typed later in Edit Orders."""
    ids = in_processing()
    finish(admin, ids, 10, 0)
    admin.patch(f"/orders/{ids[0]}/edit", json={"orderBalance": 5})
    admin.post(f"/orders/{ids[0]}/add-weight", json={"amount": 1})
    assert (total_due(local_db), bill_rows(admin)[0]["originalBalance"]) == (-1, -1)


def test_gold_added_after_excess_was_returned(admin, in_processing, local_db):
    ids = in_processing()
    finish(admin, ids, 8.5, 0.5, goldReturnedImmediately=True)
    assert total_due(local_db) == 0
    admin.post(f"/orders/{ids[0]}/add-weight", json={"amount": 2})
    [row] = bill_rows(admin)
    assert (row["goldReturnedImmediately"], row["orderBalance"]) == (False, -3)
    # 3 owed, 1 of it already handed back.
    assert [(p["amountPaid"], p["balanceDue"]) for p in row["duePayments"]] == [(1, -2)]
    assert total_due(local_db) == -2
    assert admin.delete(f"/orders/{ids[0]}").json()["customerDueAfter"] == 0


def test_deleting_the_last_open_item_fixes_the_due_once(admin, in_processing, local_db):
    ids = in_processing(3)
    finish(admin, ids[:1])
    answers = [admin.delete(f"/orders/{order_id}").json() for order_id in ids[1:]]
    assert [answer["customerDueAfter"] for answer in answers] == [0, 3]
    [row] = bill_rows(admin)
    assert (row["orderBalance"], row["originalBalance"]) == (3, 3)
    assert admin.delete(f"/orders/{ids[0]}").json()["customerDueAfter"] == 0


@pytest.mark.parametrize(("method", "path"), [("PUT", ""), ("PATCH", "/edit")])
def test_given_weight_is_edited_for_the_whole_bill(admin, new_bill, local_db, method, path):
    ids = new_bill(2)
    admin.request(method, f"/orders/{ids[1]}{path}", json={"weight": 12, "finalWeight": 4})
    assert [(r["weight"], r["finalWeight"]) for r in bill_rows(admin)] == [(12, 0), (12, 4)]
    # An old v1 bill can have different weights. Saving one item unchanged must not spread it.
    local_db.get(Order, ids[0]).weight = 10
    local_db.commit()
    admin.request(method, f"/orders/{ids[1]}{path}", json={"weight": 12})
    assert [r["weight"] for r in bill_rows(admin)] == [10, 12]


@pytest.mark.parametrize(("method", "path"), [("PUT", ""), ("PATCH", "/edit")])
def test_measurement_is_edited_for_the_whole_bill(admin, new_bill, method, path):
    """The bill 81 mistake: every item must keep a weight that fits its own touch."""
    gold = {"touchValue": 10, "fineness": 92, "touchType": "half", "weight": 10.81}
    ids = new_bill(2)
    admin.request(method, f"/orders/{ids[0]}{path}", json=gold)
    assert [row["touchValue"] for row in bill_rows(admin)] == [10, 10]
    right = gold | {"touchValue": 20, "weight": 21.63}
    admin.request(method, f"/orders/{ids[1]}{path}", json=right | {"customPurity": 0})
    for row in bill_rows(admin):
        assert {key: row[key] for key in right} == right


# --- Two requests at once ---


def complete(ids):
    return lambda db: bills.complete_batch(
        db, ids, finished_weight=6, wastage=0.5, is_rework=False, gold_returned=False
    )


def test_two_last_batches_at_once_count_the_due_once(in_processing, local_engine, local_db):
    for n in range(5):
        before = total_due(local_db)
        a, b = in_processing(2, bill_no=f"B-{n}", token_no=n + 1)
        results = at_the_same_time(local_engine, complete([a]), complete([b]))
        assert sorted(result.is_last_batch for result in results) == [False, True]
        assert total_due(local_db) - before == 3


def test_same_batch_sent_twice_counts_once(in_processing, local_engine, local_db):
    ids = in_processing(weight=5)
    results = at_the_same_time(local_engine, complete(ids), complete(ids))
    assert sorted(getattr(result, "status_code", 200) for result in results) == [200, 409]
    assert total_due(local_db) == 1.5


def test_bills_of_one_customer_finished_at_once(in_processing, local_engine, local_db):
    jobs = [complete(in_processing(weight=5, bill_no=f"B-{n}", token_no=n + 1)) for n in range(6)]
    at_the_same_time(local_engine, *jobs)
    assert total_due(local_db) == 9


def test_same_bill_number_claimed_at_once(people, local_engine, local_db):
    def create(db):
        bills.claim_bill_no(db, "B-9")
        db.add(Order(token_no=9, bill_no="B-9", contact_no="", customer_id=people["customer"]))

    results = at_the_same_time(local_engine, *[create] * 5)
    assert sorted(getattr(result, "status_code", 200) for result in results) == [200] + [409] * 4
    assert len(local_db.scalars(select(Order)).all()) == 1


def test_add_weight_while_the_bill_is_finished(in_processing, local_engine, local_db):
    """Either order is fine: the gold must count exactly once."""
    for n in range(5):
        before = total_due(local_db)
        ids = in_processing(2, weight=5, bill_no=f"B-{n}", token_no=n + 1)
        results = at_the_same_time(
            local_engine, complete(ids), lambda db, i=ids[1]: bills.add_weight(db, i, 1, "")
        )
        assert not [result for result in results if isinstance(result, Exception)]
        assert total_due(local_db) - before == 0.5


def test_finish_and_delivery_dates_are_saved(admin, in_processing, monkeypatch):
    """Both ways to finish and to deliver. Rework is not finished, so it gets no date."""
    # A clock that moves on every call, as on a slow machine: items handled together still
    # have to share one time.
    ticks = itertools.count()
    start = datetime(2026, 12, 17, 6)

    def clock():
        return start + timedelta(seconds=next(ticks))

    for module in ("app.services.bills", "app.routers.orders"):
        monkeypatch.setattr(f"{module}.utcnow", clock)
    single, batch = in_processing(), in_processing(2, bill_no="B-2", token_no=2)
    body = {"finishedWeight": 9, "wastage": 0.5}
    again = admin.post(f"/orders/{single[0]}/complete", json=body | {"isRework": True}).json()
    assert (again["data"]["status"], again["data"]["completedAt"]) == ("pending", None)

    employee = again["data"]["employeeId"]
    assert (
        admin.post(f"/orders/{single[0]}/assign", json={"employeeId": employee}).status_code == 200
    )
    done = admin.post(f"/orders/{single[0]}/complete", json=body).json()["data"]
    assert done["completedAt"] and done["deliveredAt"] is None
    delivered = admin.post(f"/orders/{single[0]}/deliver", json={}).json()["data"]
    assert delivered["completedAt"] == done["completedAt"] <= delivered["deliveredAt"]

    finish(admin, batch)
    assert admin.post("/orders/deliver-batch", json={"orderIds": batch}).status_code == 200
    rows = admin.get("/orders/bill-group?billNo=B-2&tokenNo=2").json()["items"]
    assert len({(row["completedAt"], row["deliveredAt"]) for row in rows}) == 1
    assert all(row["deliveredAt"] for row in rows)
