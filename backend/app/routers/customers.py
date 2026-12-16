from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.crud import apply_changes, commit_or_409, get_or_404
from app.db import get_db
from app.models import Customer, Order
from app.schemas.common import DataResponse
from app.schemas.customers import (
    CustomerCreate,
    CustomerDetail,
    CustomerOut,
    CustomerPage,
    CustomerUpdate,
)
from app.schemas.orders import OrderForBill
from app.services.customers import next_customer_code
from app.services.order_queries import orders_for_bill

router = APIRouter(prefix="/customers", tags=["customers"])
Db = Annotated[Session, Depends(get_db)]

_CONFLICTS = {
    "customers_phone_key": "Another customer already has this phone number",
    "customers_customer_code_key": "Could not allocate a customer code, please retry",
}
_HAS_HISTORY = "Cannot delete customer with existing orders"
_DELETE_CONFLICTS = {
    "orders_customer_id_fkey": _HAS_HISTORY,
    "due_payments_customer_id_fkey": _HAS_HISTORY,
}


@router.get("", response_model=CustomerPage)
def list_customers(
    db: Db,
    search: str = "",
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(alias="pageSize", ge=1)] = 100,
):
    query = select(Customer)
    if search:
        query = query.where(
            or_(
                Customer.name.icontains(search, autoescape=True),
                Customer.phone.contains(search, autoescape=True),
                Customer.city.icontains(search, autoescape=True),
                Customer.customer_code.contains(search, autoescape=True),
            )
        )
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    customers = db.scalars(
        query.order_by(Customer.created_at.desc(), Customer.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {"data": customers, "total": total, "page": page, "page_size": page_size}


@router.post("", response_model=DataResponse[CustomerOut], status_code=201)
def create_customer(body: CustomerCreate, db: Db):
    customer = Customer(**body.changes(), customer_code=next_customer_code(db))
    db.add(customer)
    commit_or_409(db, _CONFLICTS)
    return {"data": customer}


@router.get("/by-code/{code}", response_model=CustomerOut | None)
def customer_by_code(code: str, db: Db):
    """null (not 404) if nobody has this code: the screen shows its own message."""
    return db.scalar(select(Customer).where(Customer.customer_code == code.strip()))


@router.get("/by-phone/{phone}", response_model=CustomerOut | None)
def customer_by_phone(phone: str, db: Db):
    """null (not 404) if nobody has this phone: the screen offers to create a customer."""
    return db.scalar(select(Customer).where(Customer.phone == phone.strip()))


@router.get("/{customer_id}", response_model=DataResponse[CustomerDetail])
def get_customer(customer_id: str, db: Db):
    customer = get_or_404(db, Customer, customer_id, "Customer")
    orders = db.scalars(
        select(Order)
        .where(Order.customer_id == customer_id)
        .options(selectinload(Order.model), selectinload(Order.employee))
        .order_by(Order.rec_date.desc(), Order.id)
    ).all()
    columns = {name: getattr(customer, name) for name in CustomerOut.model_fields}
    return {"data": columns | {"orders": orders}}


@router.get("/{customer_id}/orders", response_model=list[OrderForBill])
def customer_orders(customer_id: str, db: Db):
    return orders_for_bill(db, Order.customer_id == customer_id)


@router.patch("/{customer_id}", response_model=DataResponse[CustomerOut])
def update_customer(customer_id: str, body: CustomerUpdate, db: Db):
    customer = get_or_404(db, Customer, customer_id, "Customer")
    apply_changes(customer, body.changes())
    commit_or_409(db, _CONFLICTS)
    return {"data": customer}


@router.delete("/{customer_id}")
def delete_customer(customer_id: str, db: Db) -> dict[str, bool | str]:
    db.delete(get_or_404(db, Customer, customer_id, "Customer"))
    commit_or_409(db, _DELETE_CONFLICTS)
    return {"success": True, "message": "Deleted successfully"}
