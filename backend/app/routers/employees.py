from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud import apply_changes, get_or_404
from app.db import get_db
from app.models import Employee, Order
from app.models.base import utcnow
from app.schemas.common import DataResponse, MessageResponse
from app.schemas.masters import EmployeeCreate, EmployeeOut, EmployeeUpdate
from app.schemas.orders import OrderForBill
from app.services.order_queries import orders_for_bill

router = APIRouter(prefix="/employees", tags=["employees"])
Db = Annotated[Session, Depends(get_db)]


@router.get("", response_model=DataResponse[list[EmployeeOut]])
def list_employees(db: Db):
    employees = db.scalars(select(Employee).order_by(Employee.created_at.desc(), Employee.id))
    return {"data": employees.all()}


@router.post("", response_model=DataResponse[EmployeeOut], status_code=201)
def create_employee(body: EmployeeCreate, db: Db):
    employee = Employee(**body.changes() | {"joined_at": body.joined_at or utcnow()})
    db.add(employee)
    db.commit()
    return {"data": employee}


@router.get("/{employee_id}/orders", response_model=list[OrderForBill])
def employee_orders(employee_id: str, db: Db):
    return orders_for_bill(db, Order.employee_id == employee_id)


@router.patch("/{employee_id}", response_model=DataResponse[EmployeeOut])
def update_employee(employee_id: str, body: EmployeeUpdate, db: Db):
    employee = get_or_404(db, Employee, employee_id, "Employee")
    apply_changes(employee, body.changes())
    db.commit()
    return {"data": employee}


@router.delete("/{employee_id}")
def delete_employee(employee_id: str, db: Db) -> MessageResponse:
    """Orders of this employee stay; the database clears their employee."""
    db.delete(get_or_404(db, Employee, employee_id, "Employee"))
    db.commit()
    return MessageResponse(message="Deleted successfully")
