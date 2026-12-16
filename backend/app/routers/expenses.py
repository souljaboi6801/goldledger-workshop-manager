from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud import apply_changes, get_or_404
from app.db import get_db
from app.models import Expense
from app.models.base import utcnow
from app.schemas.common import ClientDate, DataResponse, MessageResponse
from app.schemas.expenses import ExpenseCreate, ExpenseOut, ExpenseUpdate
from app.security import CurrentUser, require_user

router = APIRouter(prefix="/expenses", tags=["expenses"])
Db = Annotated[Session, Depends(get_db)]


@router.get("", response_model=DataResponse[list[ExpenseOut]])
def list_expenses(
    db: Db,
    start: Annotated[ClientDate, Query(alias="startDate")] = None,
    end: Annotated[ClientDate, Query(alias="endDate")] = None,
):
    query = select(Expense).order_by(Expense.date.desc(), Expense.id)
    if start:
        query = query.where(Expense.date >= start)
    if end:
        query = query.where(Expense.date <= end)
    return {"data": db.scalars(query).all()}


@router.post("", response_model=DataResponse[ExpenseOut], status_code=201)
def create_expense(
    body: ExpenseCreate, db: Db, user: Annotated[CurrentUser, Depends(require_user)]
):
    values = {"created_by": user.email} | body.changes() | {"date": body.date or utcnow()}
    expense = Expense(**values)
    db.add(expense)
    db.commit()
    return {"data": expense}


@router.patch("/{expense_id}", response_model=DataResponse[ExpenseOut])
def update_expense(expense_id: str, body: ExpenseUpdate, db: Db):
    expense = get_or_404(db, Expense, expense_id, "Expense")
    changes = body.changes()
    if body.date is None:
        changes.pop("date", None)
    apply_changes(expense, changes)
    db.commit()
    return {"data": expense}


@router.delete("/{expense_id}")
def delete_expense(expense_id: str, db: Db) -> MessageResponse:
    db.delete(get_or_404(db, Expense, expense_id, "Expense"))
    db.commit()
    return MessageResponse(message="Deleted")
