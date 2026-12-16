import re
from threading import Barrier, Thread

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Customer, DuePayment, Employee, Model, Order
from app.models.base import utcnow
from app.services.customers import next_customer_code

JS_DATE = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")
CUSTOMER_KEYS = {
    "id", "customerCode", "name", "phone", "city", "idProofType", "idProofNumber",
    "address", "totalDue", "lastWhatsAppAlertAt", "createdAt", "updatedAt",
}  # fmt: skip
ORDER_KEYS = {
    "id", "tokenNo", "billNo", "recDate", "contactNo", "customerId", "modelId", "employeeId",
    "weight", "fineness", "fullTouch", "halfTouch", "touchMode", "touchValue", "touchType",
    "customPurity", "length", "lengthUnit", "clip", "phoneOrder", "seal", "finalWeight",
    "balance", "wastage", "makingCharges", "expectedDelivery", "finishedWeight", "totalWeight",
    "givenWeight", "orderBalance", "originalBalance", "status", "processingConfirmed",
    "processingConfirmedAt", "goldReturnedImmediately", "isRework", "remarks", "weightRemarks",
    "createdAt", "updatedAt", "completedAt", "deliveredAt",
}  # fmt: skip


def create(admin, **body):
    return admin.post("/customers", json={"name": "Test Customer"} | body)


@pytest.fixture
def order(local_db) -> Order:
    customer = Customer(name="Test Customer", customer_code="1", phone="9000000001")
    order = Order(
        token_no=7,
        bill_no="B-7",
        contact_no="9000000001",
        length="12.5+12.5",
        customer=customer,
        model=Model(name="Chain"),
        employee=Employee(name="Worker", role="Polish"),
    )
    local_db.add(order)
    local_db.flush()
    for paid, day in ((2.0, 2), (1.0, 1)):
        local_db.add(
            DuePayment(
                customer=customer,
                related_order=order,
                previous_due=5,
                amount_paid=paid,
                balance_due=3,
                paid_at=utcnow().replace(year=2026, month=1, day=day),
            )
        )
    local_db.commit()
    return order


def test_create_returns_the_whole_customer(admin):
    response = create(admin, phone=" 9000000001 ", city="Chennai", address="", unknown="x")
    assert response.status_code == 201
    data = response.json()["data"]
    assert set(data) == CUSTOMER_KEYS
    assert data["phone"] == "9000000001"
    assert (data["customerCode"], data["city"], data["address"]) == ("1", "Chennai", "")
    assert (data["totalDue"], data["lastWhatsAppAlertAt"]) == (0, None)
    assert JS_DATE.fullmatch(data["createdAt"])


def test_codes_continue_after_the_highest_number(admin, local_db):
    for code in ("9", "10", "VIP", "12A", None):
        local_db.add(Customer(name="x", customer_code=code))
    local_db.commit()
    assert create(admin).json()["data"]["customerCode"] == "13"


def test_several_customers_without_a_phone_are_allowed(admin):
    for phone in ("", "   "):
        response = create(admin, phone=phone)
        assert (response.status_code, response.json()["data"]["phone"]) == (201, None)


def test_duplicate_phone_is_a_clear_409(admin):
    create(admin, phone="9000000001")
    response = create(admin, phone="9000000001")
    assert response.status_code == 409
    assert response.json() == {"error": "Another customer already has this phone number"}


@pytest.mark.parametrize("body", [{"name": ""}, {"name": None}, {"name": 5}, {"city": None}])
def test_invalid_customer_is_rejected(admin, body):
    response = create(admin, **body)
    assert response.status_code == 400
    assert response.json()["error"][0]["path"] == list(body)


def test_customers_created_at_the_same_time_get_different_codes(local_engine, local_db):
    barrier, errors = Barrier(8), []

    def run():
        try:
            with Session(local_engine) as db:
                barrier.wait()
                db.add(Customer(name="x", customer_code=next_customer_code(db)))
                db.commit()
        except Exception as exc:
            errors.append(exc)

    threads = [Thread(target=run) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert errors == []
    codes = local_db.scalars(select(Customer.customer_code)).all()
    assert sorted(codes) == [str(n) for n in range(1, 9)]


def test_list_is_newest_first_with_paging(admin):
    for name in ("A", "B", "C"):
        create(admin, name=name)
    first = admin.get("/customers?page=1&pageSize=2").json()
    assert [c["name"] for c in first["data"]] == ["C", "B"]
    assert (first["total"], first["page"], first["pageSize"]) == (3, 1, 2)
    assert [c["name"] for c in admin.get("/customers?page=2&pageSize=2").json()["data"]] == ["A"]
    assert admin.get("/customers").json()["pageSize"] == 100
    assert admin.get("/customers?page=0").status_code == 400


@pytest.mark.parametrize(
    ("search", "found"),
    [("test", 1), ("MADU", 1), ("90000", 1), ("1", 1), ("nobody", 0), ("%", 0), ("_", 0)],
)
def test_search_by_name_city_phone_or_code(admin, search, found):
    create(admin, phone="9000000000", city="Madurai")
    body = admin.get("/customers", params={"search": search}).json()
    assert (len(body["data"]), body["total"]) == (found, found)


def test_lookup_by_code_and_phone(admin):
    created = create(admin, phone="+91 9000000001").json()["data"]
    assert admin.get("/customers/by-code/1").json() == created
    assert admin.get("/customers/by-phone/%2B91%209000000001").json() == created
    for url in ("/customers/by-code/99", "/customers/by-phone/99"):
        response = admin.get(url)
        assert (response.status_code, response.json()) == (200, None)


def test_update_changes_only_what_was_sent(admin):
    created = create(admin, phone="9000000001", city="Chennai").json()["data"]
    url = f"/customers/{created['id']}"
    updated = admin.patch(url, json={"city": "Salem", "idProofType": "PAN"}).json()["data"]
    changed = {key for key in CUSTOMER_KEYS if updated[key] != created[key]}
    assert changed - {"updatedAt"} == {"city", "idProofType"}


def test_update_phone_rules(admin):
    first = create(admin, phone="9000000001").json()["data"]
    second = create(admin).json()["data"]
    url = f"/customers/{second['id']}"
    # The edit form sends "" for a customer without a phone. The old API refused that.
    assert admin.patch(url, json={"name": "New", "phone": ""}).json()["data"]["phone"] is None
    assert admin.patch(url, json={"phone": "12345"}).status_code == 400
    assert admin.patch(url, json={"phone": first["phone"]}).status_code == 409


def test_client_cannot_set_the_due_or_the_code(admin):
    created = create(admin, totalDue=99, customerCode="77").json()["data"]
    assert (created["totalDue"], created["customerCode"]) == (0, "1")
    url = f"/customers/{created['id']}"
    updated = admin.patch(url, json={"totalDue": 99, "customerCode": "77"}).json()["data"]
    assert (updated["totalDue"], updated["customerCode"]) == (0, "1")


def test_customer_with_orders(admin, order):
    data = admin.get(f"/customers/{order.customer_id}").json()["data"]
    assert set(data) == CUSTOMER_KEYS | {"orders"}
    [listed] = admin.get("/customers").json()["data"]
    assert {key: data[key] for key in CUSTOMER_KEYS} == listed
    [item] = data["orders"]
    assert set(item) == ORDER_KEYS | {"model", "employee"}
    assert (item["model"]["name"], item["employee"]["role"]) == ("Chain", "Polish")


@pytest.mark.parametrize("owner", ["customers", "employees"])
def test_orders_for_the_bill_view(admin, order, owner):
    owner_id = order.customer_id if owner == "customers" else order.employee_id
    [item] = admin.get(f"/{owner}/{owner_id}/orders").json()
    assert set(item) == ORDER_KEYS | {"customer", "model", "employee", "duePayments"}
    assert item["length"] == "12.5+12.5"
    assert item["customer"] == {
        "name": "Test Customer",
        "phone": "9000000001",
        "city": None,
        "customerCode": "1",
        "totalDue": 0,
    }
    assert (item["model"], item["employee"]) == ({"name": "Chain"}, {"name": "Worker"})
    # Oldest payment first.
    assert [p["amountPaid"] for p in item["duePayments"]] == [1, 2]
    assert set(item["duePayments"][0]) == {"amountPaid", "balanceDue", "paidAt", "notes"}


def test_items_of_one_bill_stay_in_item_order(admin, order, local_db):
    for seal in ("item 2", "item 3"):
        local_db.add(
            Order(
                token_no=7,
                bill_no="B-7",
                contact_no="",
                seal=seal,
                customer_id=order.customer_id,
                created_at=order.created_at,
            )
        )
        local_db.flush()
    local_db.commit()
    items = admin.get(f"/customers/{order.customer_id}/orders").json()
    assert [item["seal"] for item in items] == [None, "item 2", "item 3"]


def test_orders_of_an_unknown_customer_is_an_empty_list(admin):
    assert admin.get("/customers/nope/orders").json() == []


def test_delete(admin, order):
    free = create(admin, name="Free").json()["data"]
    response = admin.delete(f"/customers/{free['id']}")
    assert response.json() == {"success": True, "message": "Deleted successfully"}

    blocked = admin.delete(f"/customers/{order.customer_id}")
    assert blocked.status_code == 409
    assert blocked.json() == {"error": "Cannot delete customer with existing orders"}
    assert admin.get(f"/customers/{order.customer_id}").status_code == 200


@pytest.mark.parametrize("method", ["get", "patch", "delete"])
def test_unknown_customer_is_404(admin, method):
    kwargs = {"json": {"name": "x"}} if method == "patch" else {}
    response = admin.request(method, "/customers/nope", **kwargs)
    assert (response.status_code, response.json()) == (404, {"error": "Customer not found"})
