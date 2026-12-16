"""Due reminders by WhatsApp. Other messages are sent by the order and payment endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crud import get_or_404
from app.db import get_db
from app.models import Customer
from app.schemas.whatsapp import (
    AlertPreview,
    AlertRequest,
    AlertSent,
    AlertSkipped,
    BulkPreview,
    BulkResult,
)
from app.services import notify
from app.services.due import SETTLED
from app.services.whatsapp import is_allowed

router = APIRouter(prefix="/whatsapp", tags=["whatsapp"])
Db = Annotated[Session, Depends(get_db)]

DEMO = "Demo mode: this is a preview only, nothing is sent"


@router.post(
    "/send-alert",
    response_model=BulkPreview | BulkResult | AlertPreview | AlertSkipped | AlertSent,
)
def send_alert(body: AlertRequest, db: Db):
    if body.bulk:
        return _bulk(db, preview=body.preview)
    if not body.customer_id:
        raise HTTPException(400, "customerId is required")
    customer = get_or_404(db, Customer, body.customer_id, "Customer")
    if abs(customer.total_due) < SETTLED:
        raise HTTPException(400, "Customer has no outstanding due")
    if body.preview:
        return AlertPreview(message=notify.due_alert_text(db, customer))

    if db.info.get("demo"):
        raise HTTPException(409, DEMO)
    result = notify.due_alert(db, customer, body.custom_message.strip() or None)
    if result == "skipped":
        return AlertSkipped(customer_name=customer.name)
    if result == "blocked":
        # Not 403: the screens treat that as "log in again".
        raise HTTPException(409, "Not sent: this demo only messages the allowed test number")
    if result == "failed":
        raise HTTPException(502, "WhatsApp could not send the message")
    return AlertSent()


def _bulk(db: Session, *, preview: bool) -> BulkPreview | BulkResult:
    owing = db.scalars(
        select(Customer).where(Customer.total_due >= SETTLED).order_by(Customer.name, Customer.id)
    ).all()
    without_phone = [customer.name for customer in owing if not customer.phone]
    demo = db.info.get("demo")
    if demo and not preview:
        raise HTTPException(409, DEMO)
    # A demo visitor sees who would get a message.
    receivers = [c for c in owing if (c.phone if demo else is_allowed(c.phone))]
    blocked = len(owing) - len(without_phone) - len(receivers)
    if preview:
        sample = notify.due_alert_text(db, receivers[0]) if receivers else ""
        return BulkPreview(
            count=len(receivers), preview=sample, skipped=without_phone, blocked=blocked
        )
    sent = sum(notify.due_alert(db, customer) == "sent" for customer in receivers)
    return BulkResult(
        sent=sent,
        failed=len(receivers) - sent,
        total=len(receivers),
        skipped=without_phone,
        blocked=blocked,
    )
