"""WhatsApp messages about saved bills and dues.

Call these after the commit: a failed message must never undo an order or a payment.
"""

import logging
from collections.abc import Callable

from sqlalchemy import Select, select
from sqlalchemy.orm import Session, selectinload

from app.models import Customer, Order
from app.models.base import utcnow
from app.services import messages, whatsapp
from app.services.bills import DONE
from app.services.whatsapp import WhatsAppResult

logger = logging.getLogger(__name__)


def receiving(db: Session, order: Order, *, corrected: bool = False) -> WhatsAppResult:
    """A new bill was saved, or corrected before the work started."""

    def text() -> str:
        rows = _bill_rows(db, order)
        return messages.receiving(order.customer.name, rows, corrected=corrected)

    return _send(db, order.customer, text)


def delivery(db: Session, batch: list[Order]) -> WhatsAppResult:
    """Items of one bill were handed over together."""
    first = batch[0]
    ids = {order.id for order in batch}

    def text() -> str:
        rows = _bill_rows(db, first)
        return messages.delivery(first.customer.name, rows, [r for r in rows if r.id in ids])

    return _send(db, first.customer, text)


def due_changed(
    db: Session, order: Order, grams: float, *, returned_by_shop: bool = False
) -> WhatsAppResult:
    """Gold came in or went out for a finished bill."""
    customer = order.customer

    def text() -> str:
        return messages.due_update(
            customer.name,
            customer.total_due,
            _finished_orders(db, customer),
            changed_bill=(order.bill_no, order.token_no),
            grams=grams,
            returned_by_shop=returned_by_shop,
        )

    return _send(db, customer, text, about_due=True)


def due_alert(db: Session, customer: Customer, custom_text: str | None = None) -> WhatsAppResult:
    """A reminder. The owner can change the text before sending."""

    def text() -> str:
        return custom_text or due_alert_text(db, customer)

    return _send(db, customer, text, about_due=True)


def due_alert_text(db: Session, customer: Customer) -> str:
    return messages.due_alert(customer.name, customer.total_due, _finished_orders(db, customer))


def _finished_orders(db: Session, customer: Customer) -> list[Order]:
    """Newest bills first."""
    return _load(
        db,
        select(Order)
        .where(Order.customer_id == customer.id, Order.status.in_(DONE))
        .order_by(Order.created_at.desc(), Order.id),
    )


def _bill_rows(db: Session, order: Order) -> list[Order]:
    return _load(
        db,
        select(Order)
        .where(Order.bill_no == order.bill_no, Order.token_no == order.token_no)
        .order_by(Order.id),
    )


def _load(db: Session, query: Select[tuple[Order]]) -> list[Order]:
    query = query.options(selectinload(Order.model), selectinload(Order.due_payments))
    # populate_existing: a payment saved a moment ago must be counted.
    return list(db.scalars(query.execution_options(populate_existing=True)))


def _send(
    db: Session, customer: Customer, text: Callable[[], str], *, about_due: bool = False
) -> WhatsAppResult:
    if db.info.get("demo"):
        return "demo"  # a demo visitor can look at every message, but never send one
    try:
        body, phone = text(), customer.phone
        # Give the database connection back while waiting for Twilio.
        db.commit()
        result = whatsapp.send(phone, body)
        if result == "sent" and about_due:
            customer.last_whatsapp_alert_at = utcnow()
            db.commit()
        return result
    except Exception:
        # The order or payment is already saved. Report a failed message, nothing more.
        logger.exception("WhatsApp message failed")
        db.rollback()
        return "failed"
