from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.crud import get_or_404
from app.db import get_db
from app.models import ExpenseType
from app.schemas.common import DataResponse, MessageResponse
from app.schemas.expenses import ExpenseTypeCreate, ExpenseTypeOut

router = APIRouter(prefix="/expense-types", tags=["expenses"])
Db = Annotated[Session, Depends(get_db)]


@router.get("", response_model=DataResponse[list[ExpenseTypeOut]])
def list_expense_types(db: Db):
    return {"data": db.scalars(select(ExpenseType).order_by(ExpenseType.name)).all()}


@router.post("", response_model=DataResponse[ExpenseTypeOut], status_code=201)
def create_expense_type(body: ExpenseTypeCreate, db: Db):
    """Names are unique. An existing name is returned as is, not reported as an error."""
    db.execute(
        insert(ExpenseType)
        .values(name=body.name)
        .on_conflict_do_nothing(index_elements=[ExpenseType.name])
    )
    db.commit()
    return {"data": db.scalars(select(ExpenseType).where(ExpenseType.name == body.name)).one()}


@router.delete("/{type_id}")
def delete_expense_type(type_id: str, db: Db) -> MessageResponse:
    """Expenses keep their category: they store the name, not a link to this table."""
    db.delete(get_or_404(db, ExpenseType, type_id, "Expense type"))
    db.commit()
    return MessageResponse(message="Deleted")
