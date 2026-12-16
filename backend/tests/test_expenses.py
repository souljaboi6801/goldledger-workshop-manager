import pytest

from tests.conftest import EMAIL


def create(admin, **body):
    return admin.post("/expenses", json={"category": "Rent", "amount": 100} | body)


def test_expense_types(admin):
    first = admin.post("/expense-types", json={"name": "Tea"})
    assert first.status_code == 201
    assert set(first.json()["data"]) == {"id", "name", "createdAt"}
    # Creating it again returns the same one, so the expense form never fails on a duplicate.
    again = admin.post("/expense-types", json={"name": "Tea"})
    assert (again.status_code, again.json()) == (201, first.json())

    admin.post("/expense-types", json={"name": "Auto"})
    assert [t["name"] for t in admin.get("/expense-types").json()["data"]] == ["Auto", "Tea"]
    assert admin.post("/expense-types", json={"name": ""}).status_code == 400

    url = f"/expense-types/{first.json()['data']['id']}"
    assert admin.delete(url).json() == {"message": "Deleted"}
    assert admin.delete(url).status_code == 404


def test_create_expense(admin):
    response = create(admin, amount=100.5, note="June", date="2026-06-01")
    assert response.status_code == 201
    data = response.json()["data"]
    assert set(data) == {
        "id", "category", "amount", "note", "date", "createdBy", "createdAt", "updatedAt",
    }  # fmt: skip
    assert (data["amount"], data["note"]) == (100.5, "June")
    assert data["date"] == "2026-06-01T00:00:00.000Z"
    assert data["createdBy"] == EMAIL
    assert create(admin, createdBy="owner").json()["data"]["createdBy"] == "owner"


def test_expense_without_a_date_is_dated_now(admin):
    for body in ({}, {"date": ""}):
        data = create(admin, **body).json()["data"]
        assert data["date"][:10] == data["createdAt"][:10]


@pytest.mark.parametrize(
    "body", [{"category": ""}, {"amount": 0}, {"amount": -5}, {"amount": "5"}, {"date": "soon"}]
)
def test_invalid_expense_is_rejected(admin, body):
    response = create(admin, **body)
    assert response.status_code == 400
    assert response.json()["error"][0]["path"] == list(body)


def test_list_is_newest_first_and_filters_by_date(admin):
    for day in ("2026-06-01", "2026-06-03", "2026-06-02"):
        create(admin, date=day)

    def days(**params):
        return [e["date"][8:10] for e in admin.get("/expenses", params=params).json()["data"]]

    assert days() == ["03", "02", "01"]
    assert days(startDate="2026-06-02") == ["03", "02"]
    assert days(endDate="2026-06-02") == ["02", "01"]
    assert days(startDate="2026-06-02", endDate="2026-06-02T23:59:59.999Z") == ["02"]
    assert days(startDate="") == ["03", "02", "01"]
    assert admin.get("/expenses?startDate=soon").status_code == 400


def test_update_expense(admin):
    created = create(admin, note="June", date="2026-06-01").json()["data"]
    url = f"/expenses/{created['id']}"
    updated = admin.patch(url, json={"amount": 250}).json()["data"]
    assert updated | {"updatedAt": ""} == created | {"amount": 250, "updatedAt": ""}
    assert admin.patch(url, json={"note": None}).json()["data"]["note"] is None
    assert admin.patch(url, json={"date": ""}).json()["data"]["date"] == created["date"]
    moved = admin.patch(url, json={"date": "2026-07-01"}).json()["data"]
    assert moved["date"] == "2026-07-01T00:00:00.000Z"
    for bad in ({"amount": 0}, {"amount": None}, {"category": ""}):
        assert admin.patch(url, json=bad).status_code == 400


def test_delete_expense(admin):
    url = f"/expenses/{create(admin).json()['data']['id']}"
    assert admin.delete(url).json() == {"message": "Deleted"}
    assert admin.delete(url).json() == {"error": "Expense not found"}
    assert admin.get("/expenses").json() == {"data": []}
