import pytest
from sqlalchemy import select

from app.models import Customer, Employee, GoldRate, GoldRateHistory, Model, Order

# ── models ──────────────────────────────────────────────────────────────────────


def test_model_lifecycle(admin):
    response = admin.post("/models", json={"name": "Chain", "makingChargePercent": 5})
    assert response.status_code == 201
    created = response.json()["data"]
    assert set(created) == {
        "id", "code", "name", "karat", "makingChargePercent", "weightRange", "createdAt",
        "updatedAt",
    }  # fmt: skip
    assert (created["code"], created["makingChargePercent"]) == (None, 5)

    url = f"/models/{created['id']}"
    updated = admin.patch(url, json={"name": "Ring"}).json()["data"]
    assert (updated["name"], updated["makingChargePercent"]) == ("Ring", 5)

    admin.post("/models", json={"name": "Newer"})
    assert [m["name"] for m in admin.get("/models").json()["data"]] == ["Newer", "Ring"]

    assert admin.delete(url).json() == {"message": "Deleted successfully"}
    assert admin.delete(url).status_code == 404


@pytest.mark.parametrize(
    "body",
    [
        {"name": ""},
        {"name": "x", "makingChargePercent": 101},
        {"name": "x", "makingChargePercent": -1},
        {"name": "x", "makingChargePercent": "5"},
        {"name": "x", "code": None},
    ],
)
def test_invalid_model_is_rejected(admin, body):
    assert admin.post("/models", json=body).status_code == 400


def test_duplicate_model_code_is_a_clear_409(admin):
    admin.post("/models", json={"name": "A", "code": "C1"})
    response = admin.post("/models", json={"name": "B", "code": "C1"})
    assert response.status_code == 409
    assert response.json() == {"error": "Another model already has this code"}


# ── employees ───────────────────────────────────────────────────────────────────


def test_employee_lifecycle(admin):
    response = admin.post("/employees", json={"name": "Worker", "role": "Polish", "phone": ""})
    assert response.status_code == 201
    created = response.json()["data"]
    assert set(created) == {"id", "name", "role", "phone", "joinedAt", "createdAt", "updatedAt"}
    assert created["phone"] == ""

    url = f"/employees/{created['id']}"
    updated = admin.patch(url, json={"role": "Setting"}).json()["data"]
    assert (updated["name"], updated["role"]) == ("Worker", "Setting")
    assert updated["joinedAt"] == created["joinedAt"]
    assert admin.get("/employees").json()["data"] == [updated]
    assert admin.delete(url).json() == {"message": "Deleted successfully"}


@pytest.mark.parametrize(
    ("sent", "stored"),
    [
        ("2026-01-05", "2026-01-05T00:00:00.000Z"),
        ("2026-01-05T10:30:00.500Z", "2026-01-05T10:30:00.500Z"),
        ("2026-01-05T05:30:00+05:30", "2026-01-05T00:00:00.000Z"),
    ],
)
def test_joining_date(admin, sent, stored):
    body = {"name": "Worker", "role": "Polish", "joinedAt": sent}
    assert admin.post("/employees", json=body).json()["data"]["joinedAt"] == stored


@pytest.mark.parametrize(
    "body", [{"name": "x"}, {"name": "x", "role": ""}, {"name": "x", "role": "y", "joinedAt": "?"}]
)
def test_invalid_employee_is_rejected(admin, body):
    assert admin.post("/employees", json=body).status_code == 400


def test_deleting_a_model_or_employee_keeps_their_orders(admin, local_db):
    model, employee = Model(name="Chain"), Employee(name="Worker", role="Polish")
    order = Order(
        token_no=1,
        bill_no="B-1",
        contact_no="",
        customer=Customer(name="x"),
        model=model,
        employee=employee,
    )
    local_db.add(order)
    local_db.commit()
    assert admin.delete(f"/models/{model.id}").status_code == 200
    assert admin.delete(f"/employees/{employee.id}").status_code == 200
    local_db.expire_all()
    assert local_db.execute(select(Order.model_id, Order.employee_id)).one() == (None, None)


# ── rates ───────────────────────────────────────────────────────────────────────


def history(db):
    query = select(GoldRateHistory.karat, GoldRateHistory.rate, GoldRateHistory.source)
    return [tuple(row) for row in db.execute(query.order_by(GoldRateHistory.id))]


def test_saving_a_rate_also_records_history(admin, local_db):
    response = admin.post("/rates", json={"karat": "22K", "ratePerGram": 7000.5})
    assert response.status_code == 201
    created = response.json()["data"]
    assert set(created) == {"id", "karat", "ratePerGram", "updatedAt", "createdAt"}
    assert admin.get("/rates").json()["data"] == [created]
    assert history(local_db) == [("22K", 7000.5, "manual")]


def test_bulk_rates(admin, local_db):
    body = {"rates": {"24K": 8000, "22K": 7300}, "source": "auto-live"}
    response = admin.post("/rates/bulk", json=body)
    assert (response.status_code, response.json()) == (201, {"success": True, "count": 2})
    assert history(local_db) == [("24K", 8000, "auto-live"), ("22K", 7300, "auto-live")]
    assert len(admin.get("/rates").json()["data"]) == 2


@pytest.mark.parametrize("rates", [{}, {"24K": 0}, {"24K": 8000, "22K": -1}, {"24K": "8000"}])
def test_bad_bulk_rates_save_nothing(admin, local_db, rates):
    assert admin.post("/rates/bulk", json={"rates": rates}).status_code == 400
    assert local_db.scalars(select(GoldRate)).all() == []
    assert history(local_db) == []


def test_rate_must_be_a_positive_number(admin):
    for value in ("0", "-1", '"7000"', "NaN", "Infinity"):
        response = admin.post(
            "/rates",
            content=f'{{"karat": "22K", "ratePerGram": {value}}}',
            headers={"Content-Type": "application/json"},
        )
        assert response.status_code == 400, value
