from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db import get_db
from app.models import DuePayment
from app.schemas.common import DataResponse
from app.schemas.due import CustomerPayment, PaymentCreate, PaymentSaved
from app.services import notify
from app.services.bills import record_payment

router = APIRouter(prefix="/due", tags=["due"])
Db = Annotated[Session, Depends(get_db)]


@router.get("/payment", response_model=DataResponse[list[CustomerPayment]])
def list_payments(db: Db, customer_id: Annotated[str, Query(alias="customerId")] = ""):
    query = select(DuePayment).options(selectinload(DuePayment.customer))
    if customer_id:
        query = query.where(DuePayment.customer_id == customer_id)
    return {"data": db.scalars(query.order_by(DuePayment.paid_at.desc(), DuePayment.id)).all()}


@router.post("/payment", response_model=PaymentSaved, status_code=201)
def create_payment(body: PaymentCreate, db: Db):
    payment, customer = record_payment(
        db,
        customer_id=body.customer_id,
        order_id=body.related_order_id,
        amount=body.amount_paid,
        notes=body.notes.strip(),
        gold_returned=body.gold_returned,
    )
    db.commit()
    whatsapp = notify.due_changed(
        db,
        payment.related_order,
        body.amount_paid,
        returned_by_shop=payment.balance_due > payment.previous_due,
    )
    return {
        "whatsapp": whatsapp,
        "data": payment,
        "new_total_due": customer.total_due,
        "customer_name": customer.name,
    }
