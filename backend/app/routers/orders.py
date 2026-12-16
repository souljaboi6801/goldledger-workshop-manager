import re
from datetime import date, datetime, time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, null, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.crud import apply_changes, commit_or_409, get_or_404
from app.db import get_db
from app.ids import new_cuid
from app.models import Customer, Employee, Order
from app.models.base import utcnow
from app.schemas.common import DataResponse
from app.schemas.orders import (
    AddWeight,
    Assign,
    BatchCompleted,
    BatchDelivered,
    BatchIds,
    BillCheck,
    BillCreate,
    BillCreated,
    BillItems,
    Complete,
    CompleteBatch,
    CountResult,
    Deliver,
    HistoryOrder,
    Ids,
    NextToken,
    OrderCompleted,
    OrderDeleted,
    OrderEdit,
    OrderEdited,
    OrderFull,
    OrderOut,
    OrderUpdate,
    WeightAddedOut,
)
from app.services import bills, notify
from app.services.order_queries import orders_for_bill

router = APIRouter(prefix="/orders", tags=["orders"])
Db = Annotated[Session, Depends(get_db)]

_CONFLICTS = {
    "orders_customer_id_fkey": "This customer no longer exists",
    "orders_model_id_fkey": "This model no longer exists",
    "orders_employee_id_fkey": "This employee no longer exists",
}
_FULL = (
    selectinload(Order.customer),
    selectinload(Order.model),
    selectinload(Order.employee),
)
_MAX_INT = 2_147_483_647


# --- Lists and lookups ---


@router.get("", response_model=DataResponse[list[OrderFull]])
def list_orders(db: Db, status: str = "", search: str = ""):
    query = select(Order).options(*_FULL).order_by(Order.token_no.desc(), Order.id)
    if status:
        query = query.where(Order.status == status)
    if search:
        query = query.where(Order.customer.has(Customer.name.icontains(search, autoescape=True)))
    return {"data": db.scalars(query).all()}


@router.get("/next-token", response_model=NextToken)
def next_token(db: Db):
    return {"next_token": (db.scalar(select(func.max(Order.token_no))) or 0) + 1}


@router.get("/check-bill", response_model=BillCheck)
def check_bill(
    db: Db,
    bill_no: Annotated[str, Query(alias="billNo")] = "",
    exclude_id: Annotated[str, Query(alias="excludeId")] = "",
):
    """Early warning while typing. Saving checks again, under a lock."""
    order = db.scalar(
        select(Order)
        .where(Order.bill_no == bill_no.strip(), Order.id != exclude_id)
        .order_by(Order.id)
        .limit(1)
    )
    return {"exists": order is not None, "customer_name": order.customer.name if order else None}


@router.get("/bill-group", response_model=BillItems)
def bill_group(
    db: Db,
    bill_no: Annotated[str, Query(alias="billNo", min_length=1)],
    token_no: Annotated[int, Query(alias="tokenNo", le=_MAX_INT)],
):
    """Every item of a bill, primary row first."""
    items = db.scalars(
        select(Order)
        .where(Order.bill_no == bill_no, Order.token_no == token_no)
        .options(*_FULL, selectinload(Order.due_payments))
        .order_by(Order.id)
    ).all()
    if not items:
        raise HTTPException(404, "Not found")
    return {"items": items}


@router.get("/processing", response_model=DataResponse[list[OrderFull]])
def processing_orders(db: Db, confirmed: bool | None = None):
    """confirmed=false: the Processing tab. confirmed=true: ready for the Completed tab."""
    query = select(Order).where(Order.status == "processing")
    if confirmed is not None:
        query = query.where(Order.processing_confirmed == confirmed)
    return {"data": db.scalars(query.options(*_FULL).order_by(Order.token_no, Order.id)).all()}


@router.get("/completed-status", response_model=DataResponse[list[OrderFull]])
def completed_orders(db: Db):
    query = select(Order).where(Order.status == "completed")
    return {"data": db.scalars(query.options(*_FULL).order_by(Order.token_no, Order.id)).all()}


@router.get("/history", response_model=DataResponse[list[HistoryOrder]])
def history(
    db: Db,
    search: str = "",
    from_: Annotated[date | None, Query(alias="from")] = None,
    to: date | None = None,
):
    """Finished orders, newest first. Days start and end at midnight UTC."""
    where = Order.status.in_(bills.DONE)
    if search.strip():
        matches = [
            Order.customer.has(Customer.name.icontains(search, autoescape=True)),
            Order.bill_no.icontains(search, autoescape=True),
        ]
        # Leading digits only, like parseInt.
        number = re.match(r"\s*\+?(\d+)", search, re.ASCII)
        if number and int(number[1]) <= _MAX_INT:
            matches.append(Order.token_no == int(number[1]))
        where &= or_(*matches)
    if from_:
        where &= Order.created_at >= datetime.combine(from_, time.min)
    if to:
        where &= Order.created_at <= datetime.combine(to, time(23, 59, 59, 999_000))
    return {"data": orders_for_bill(db, where)}


# --- Receiving ---


@router.post("/bulk-submit", response_model=BillCreated)
def create_bill(body: BillCreate, db: Db):
    """Create all items of a bill at once.

    No item can join a bill later, so the lowest id always stays the primary row.
    """
    get_or_404(db, Customer, body.customer_id, "Customer")
    bills.claim_bill_no(db, body.bill_no)
    now = utcnow()
    orders = [
        Order(
            **item.model_dump(exclude={"expected_delivery", "remarks"}),
            # One process hands out the ids, so they sort in item order.
            id=new_cuid(),
            token_no=body.token_no,
            bill_no=body.bill_no,
            customer_id=body.customer_id,
            contact_no=body.contact_no,
            rec_date=body.rec_date or now,
            created_at=now,
            # null(), because a plain None would save the column's default, "half".
            touch_mode=null() if item.touch_type == "purity" else item.touch_type,
            expected_delivery=item.expected_delivery or body.expected_delivery,
            remarks=item.remarks or None,
            weight_remarks=body.weight_remarks or None,
            status="pending",
        )
        for item in body.items
    ]
    db.add_all(orders)
    commit_or_409(db, _CONFLICTS)
    return {"whatsapp": notify.receiving(db, orders[0]), "count": len(orders), "orders": orders}


@router.put("/{order_id}", response_model=DataResponse[OrderFull])
def update_order(order_id: str, body: OrderUpdate, db: Db):
    rows = bills.lock_bill(db, order_id)
    order = next(row for row in rows if row.id == order_id)
    changes = body.changes()
    # As in v1: an empty model or date means "leave it", not "clear it".
    for field in ("model_id", "expected_delivery"):
        if changes.get(field) is None:
            changes.pop(field, None)
    bills.apply_bill_edit(rows, order, changes)
    commit_or_409(db, _CONFLICTS)
    return {"data": order}


# --- Pending → processing → completed → delivered ---


@router.post("/{order_id}/assign", response_model=DataResponse[OrderFull])
def assign(order_id: str, body: Assign, db: Db):
    get_or_404(db, Employee, body.employee_id, "Employee")
    rows = bills.lock_bill(db, order_id)
    order = next(row for row in rows if row.id == order_id)
    # Sending a finished order back to processing would count its due twice.
    if order.status not in ("receiving", "pending"):
        raise HTTPException(409, "This order is no longer pending. Reload and try again.")
    apply_changes(order, {"employee_id": body.employee_id, "status": "processing"})
    commit_or_409(db, _CONFLICTS)
    return {"data": order}


@router.post("/confirm-processing", response_model=CountResult)
def confirm_processing(body: Ids, db: Db):
    result = db.execute(
        update(Order)
        .where(Order.id.in_(body.ids), Order.status == "processing")
        .values(processing_confirmed=True, processing_confirmed_at=utcnow())
    )
    db.commit()
    return {"count": result.rowcount}


@router.post("/complete-batch", response_model=BatchCompleted)
def complete_batch(body: CompleteBatch, db: Db):
    done = _complete(db, body.order_ids, body)
    return {
        "count": len(done.batch),
        "is_last_batch": done.is_last_batch,
        "deferred": not done.is_last_batch,
        "completed_count": done.completed_count,
        "total_count": done.total_count,
        "new_total_due": done.new_total_due,
        "bill_balance": done.bill_balance,
    }


@router.post("/{order_id}/complete", response_model=OrderCompleted)
def complete(order_id: str, body: Complete, db: Db):
    """A batch of one item."""
    done = _complete(db, [order_id], body)
    return {"data": done.batch[0], "new_total_due": done.new_total_due}


def _complete(db: Session, order_ids: list[str], body: Complete) -> bills.Completion:
    done = bills.complete_batch(
        db,
        order_ids,
        finished_weight=body.finished_weight,
        wastage=body.wastage,
        is_rework=body.is_rework,
        gold_returned=body.gold_returned_immediately,
    )
    db.commit()
    return done


@router.post("/{order_id}/deliver", response_model=DataResponse[OrderOut])
def deliver(order_id: str, body: Deliver, db: Db):
    _, [order] = bills.lock_batch(db, [order_id], "completed")
    apply_changes(order, {"status": "delivered", "given_weight": body.given_weight})
    db.commit()
    return {"data": order}


@router.post("/deliver-batch", response_model=BatchDelivered)
def deliver_batch(body: BatchIds, db: Db):
    rows, batch = bills.lock_batch(db, body.order_ids, "completed")
    for order in batch:
        apply_changes(order, {"status": "delivered", "given_weight": order.weight})
    db.commit()
    return {
        "whatsapp": notify.delivery(db, batch),
        "delivered": len(batch),
        "is_final": all(row.status == "delivered" for row in rows),
        "customer_name": rows[0].customer.name,
    }


# --- Edit Orders ---


@router.patch("/{order_id}/edit", response_model=OrderEdited)
def edit_order(order_id: str, body: OrderEdit, db: Db):
    order = get_or_404(db, Order, order_id, "Order")
    changes = body.changes()
    new_bill_no = changes.pop("bill_no", order.bill_no)
    renamed = new_bill_no != order.bill_no
    if renamed:
        bills.claim_bill_no(db, new_bill_no)
    rows = bills.lock_bill(db, order_id)
    if renamed:
        # All items, or the bill would split in two.
        for row in rows:
            apply_changes(row, {"bill_no": new_bill_no})
    if changes.get("processing_confirmed") and not order.processing_confirmed:
        changes["processing_confirmed_at"] = utcnow()
    bills.apply_bill_edit(rows, order, changes)
    commit_or_409(db, _CONFLICTS)
    # The customer gets the corrected details only while the work has not started.
    waiting = order.status in ("receiving", "pending")
    whatsapp = notify.receiving(db, order, corrected=True) if waiting else "none"
    return {"whatsapp": whatsapp, "data": order}


@router.post("/{order_id}/add-weight", response_model=WeightAddedOut)
def add_weight(order_id: str, body: AddWeight, db: Db):
    added = bills.add_weight(db, order_id, body.amount, body.note.strip())
    db.commit()
    whatsapp = "none"
    if added.new_due is not None:
        whatsapp = notify.due_changed(db, db.get_one(Order, order_id), body.amount)
    return {
        "whatsapp": whatsapp,
        "previous_weight": added.previous_weight,
        "new_weight": added.new_weight,
        "due_changed": added.new_due is not None,
        "old_due": added.old_due,
        "new_due": added.new_due,
        "customer_name": added.customer_name,
    }


@router.delete("/{order_id}", response_model=OrderDeleted)
def delete_order(order_id: str, db: Db):
    before, after = bills.delete_order(db, order_id)
    db.commit()
    return {"customer_due_before": before, "customer_due_after": after}
