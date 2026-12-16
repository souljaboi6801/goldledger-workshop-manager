from sqlalchemy import ColumnElement, select
from sqlalchemy.orm import Session, selectinload

from app.models import Order


def orders_for_bill(db: Session, where: ColumnElement[bool]) -> list[Order]:
    """Orders with customer, model, employee and linked payments, newest first.

    Items of one bill can share the same created_at; they stay in item order (by id).
    """
    return list(
        db.scalars(
            select(Order)
            .where(where)
            .options(
                selectinload(Order.customer),
                selectinload(Order.model),
                selectinload(Order.employee),
                selectinload(Order.due_payments),
            )
            .order_by(Order.created_at.desc(), Order.id)
        )
    )
