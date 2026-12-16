"""Rules for a bill: all order rows with the same bill_no and token_no.

The goldsmith weighs items together, so a bill has one given weight (repeated on every row)
and one due. The due lives on the primary row (lowest id); the other rows store 0.

Two requests can run at the same time, on two server instances. Every function here that
changes weights or dues locks the bill's rows first and the customer second, so one request
waits for the other and then sees its result. The caller commits.
"""

from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.crud import apply_changes
from app.models import ActivityLog, Customer, DuePayment, Order
from app.schemas.orders import DeletedOrder
from app.services.due import NOISE, live_due
from app.services.weight_calc import to_decimal

DONE = ("completed", "delivered")

# Any fixed number works; it only has to be the same in every instance.
_BILL_NO_LOCK = 7_301_002
# FOR NO KEY UPDATE: blocks other changes to the row, but not new payments that only
# point at it. A plain FOR UPDATE could deadlock with them.
_ROW_LOCK = {"key_share": True}


def primary_row(rows: list[Order]) -> Order:
    """The row that holds the bill's due. Not always the row that was created first."""
    return min(rows, key=lambda row: row.id)


def claim_bill_no(db: Session, bill_no: str) -> None:
    """409 if any order uses this bill number. Otherwise it is ours until the commit."""
    db.execute(select(func.pg_advisory_xact_lock(_BILL_NO_LOCK)))
    used_by = db.scalar(select(Order).where(Order.bill_no == bill_no).limit(1))
    if used_by:
        raise HTTPException(409, f"Bill number already used for {used_by.customer.name}")


def lock_bill(db: Session, order_id: str) -> list[Order]:
    """Lock and return every row of the bill this order belongs to, lowest id first."""
    bill = db.execute(select(Order.bill_no, Order.token_no).where(Order.id == order_id)).first()
    if bill is None:
        raise HTTPException(404, "Order not found")
    rows = db.scalars(
        select(Order)
        .where(Order.bill_no == bill.bill_no, Order.token_no == bill.token_no)
        .order_by(Order.id)
        .with_for_update(**_ROW_LOCK)
        .execution_options(populate_existing=True)
    ).all()
    # While we waited for the lock, the order may have been deleted or its bill renamed.
    if order_id not in {row.id for row in rows}:
        raise HTTPException(409, "This bill was just changed somewhere else. Reload and try again.")
    return list(rows)


def lock_batch(db: Session, order_ids: list[str], status: str) -> tuple[list[Order], list[Order]]:
    """Lock a bill and return (all its rows, the chosen rows), both lowest id first.

    Every chosen row must be in `status`, so sending the same batch twice fails the second
    time instead of counting it twice.
    """
    rows = lock_bill(db, order_ids[0])
    batch = [row for row in rows if row.id in order_ids]
    if len(batch) != len(set(order_ids)):
        raise HTTPException(400, "All items must belong to the same bill")
    if any(row.status != status for row in batch):
        raise HTTPException(409, f"Some items are no longer in {status}. Reload and try again.")
    return rows, batch


def lock_customer(db: Session, customer_id: str) -> Customer:
    """Lock the customer before reading total_due, so no other change is overwritten."""
    return db.get_one(Customer, customer_id, populate_existing=True, with_for_update=_ROW_LOCK)


def is_done(rows: list[Order]) -> bool:
    """Every item is finished, so the bill's due is fixed."""
    return all(row.status in DONE for row in rows)


@dataclass
class Completion:
    batch: list[Order]
    completed_count: int
    total_count: int
    is_last_batch: bool
    new_total_due: float | None = None
    bill_balance: float | None = None


def complete_batch(
    db: Session,
    order_ids: list[str],
    *,
    finished_weight: float,
    wastage: float,
    is_rework: bool,
    gold_returned: bool,
) -> Completion:
    """Finish items that were weighed together. The last batch fixes the bill's due.

    The combined weight goes on the batch's lowest row and the others get 0, so adding up
    the rows of a bill counts every batch once.
    """
    rows, batch = lock_batch(db, order_ids, "processing")
    total = float(to_decimal(finished_weight) + to_decimal(wastage))
    for row in batch:
        holds_weight = row is batch[0]
        row.finished_weight = finished_weight if holds_weight else 0
        row.wastage = wastage if holds_weight else 0
        row.total_weight = total if holds_weight else 0
        row.is_rework = is_rework
        row.status = "pending" if is_rework else "completed"

    result = Completion(
        batch=batch,
        completed_count=sum(row.status in DONE for row in rows),
        total_count=len(rows),
        is_last_batch=is_done(rows),
    )
    if result.is_last_batch:
        result.new_total_due = _fix_due(db, rows, gold_returned=gold_returned)
        result.bill_balance = primary_row(rows).order_balance
    return result


def _fix_due(db: Session, rows: list[Order], *, gold_returned: bool = False) -> float:
    """All items are finished: work out the bill's due once and add it to the customer's."""
    primary = primary_row(rows)
    consumed = sum(to_decimal(row.finished_weight) + to_decimal(row.wastage) for row in rows)
    balance = consumed - to_decimal(primary.weight)
    # Only possible when the shop owes gold: it was handed back on the spot.
    returned = gold_returned and balance < 0
    primary.order_balance = primary.original_balance = float(balance)
    primary.gold_returned_immediately = returned

    customer = lock_customer(db, primary.customer_id)
    if not returned:
        customer.total_due = float(to_decimal(customer.total_due) + balance)
    return customer.total_due


def apply_bill_edit(rows: list[Order], order: Order, changes: dict[str, Any]) -> None:
    """Save edited fields on one item. A new given weight goes on every item of the bill.

    Only a weight that really changed: the forms always send it back, also untouched.
    """
    if changes.get("weight", order.weight) != order.weight:
        for row in rows:
            apply_changes(row, {"weight": changes["weight"]})
    apply_changes(order, changes)


@dataclass
class WeightAdded:
    previous_weight: float
    new_weight: float
    old_due: float | None = None
    new_due: float | None = None
    customer_name: str | None = None


def add_weight(db: Session, order_id: str, amount: float, note: str) -> WeightAdded:
    """The customer brings more gold for a bill.

    The gold belongs to the bill, so every row gets the new given weight. Before the bill is
    finished that is enough: the due is worked out later. After that, the customer's due and
    the bill's due both go down by the amount.
    """
    rows = lock_bill(db, order_id)
    primary = primary_row(rows)
    grams = to_decimal(amount)
    result = WeightAdded(primary.weight, float(to_decimal(primary.weight) + grams))
    for row in rows:
        row.weight = result.new_weight

    if is_done(rows):
        customer = lock_customer(db, primary.customer_id)
        result.customer_name = customer.name
        result.old_due = customer.total_due
        result.new_due = float(to_decimal(customer.total_due) - grams)
        customer.total_due = result.new_due
        _record_added_gold(db, primary, customer, result.old_due, grams, note)

    order = next(row for row in rows if row.id == order_id)
    description = f"Added {amount:.3f}g to Bill {order.bill_no} / Token {order.token_no}"
    db.add(
        ActivityLog(
            action="weight_added",
            entity_type="order",
            entity_id=order.id,
            description=f"{description} — {note}" if note else description,
            metadata_={
                "previousWeight": result.previous_weight,
                "newWeight": result.new_weight,
                "amount": amount,
                "previousTotalDue": result.old_due,
                "newTotalDue": result.new_due,
                "status": order.status,
            },
        )
    )
    return result


def _record_added_gold(
    db: Session, primary: Order, customer: Customer, old_due: float, grams: Decimal, note: str
) -> None:
    """Lower the due of a finished bill by the added gold and keep a payment record.

    A payment linked to a bill always moves its due towards zero. That is right when the
    customer owed gold, but when the shop owes, added gold moves the due away from zero. Then
    the bill's balance itself is lowered, and the payment record is not linked to the bill.
    """
    reason = "dded after completion via Edit Orders"
    new_due = customer.total_due
    stored = primary.original_balance
    anchor = to_decimal(primary.order_balance if stored is None else stored)
    customer_owed = anchor > 0
    if not customer_owed:
        primary.order_balance = float(to_decimal(primary.order_balance) - grams)
        primary.original_balance = float(anchor - grams)
        reason += f" (Bill {primary.bill_no})"
        if primary.gold_returned_immediately:
            # "Returned" means due 0, which is no longer true. The gold handed back then
            # becomes a normal payment, so only the new gold is still owed.
            primary.gold_returned_immediately = False
            db.add(
                DuePayment(
                    customer_id=customer.id,
                    related_order_id=primary.id,
                    previous_due=float(to_decimal(new_due) + anchor),
                    amount_paid=float(-anchor),
                    balance_due=new_due,
                    notes="Gold returned at delivery",
                )
            )
    db.add(
        DuePayment(
            customer_id=customer.id,
            related_order_id=primary.id if customer_owed else None,
            previous_due=old_due,
            amount_paid=float(grams),
            balance_due=new_due,
            notes=f"{note} (a{reason})" if note else f"A{reason}",
        )
    )


def delete_order(db: Session, order_id: str) -> tuple[float, float]:
    """Delete one item and log it. Returns the customer's due (before, after).

    The last item of a bill takes the bill's due and payments with it. While other items
    remain, the bill still exists: the figures and payments of a finished item move to the next
    row and the customer's due does not change. If only finished items remain, the bill is
    finished and its due is added.
    """
    rows = lock_bill(db, order_id)
    order = next(row for row in rows if row.id == order_id)
    others = [row for row in rows if row is not order]
    customer = lock_customer(db, order.customer_id)
    before = customer.total_due
    metadata = {
        "deletedOrderSnapshot": DeletedOrder.model_validate(order).model_dump(
            mode="json", by_alias=True
        ),
        "customerDueBefore": before,
    }

    if others and order.status in DONE:
        heir = _move_figures(db, order, others, was_primary=order is primary_row(rows))
        metadata["figuresMovedTo"] = heir.id
    else:
        due = live_due(order) if order.status in DONE else Decimal(0)
        if abs(due) > NOISE:
            customer.total_due = float(to_decimal(before) - due)
        db.execute(delete(DuePayment).where(DuePayment.related_order_id == order.id))
        if others and is_done(others):
            # It was the last open item, so the rest of the bill is finished now.
            _fix_due(db, others)

    after = customer.total_due
    name = order.model.name if order.model else "—"
    db.add(
        ActivityLog(
            action="deleted",
            entity_type="order",
            entity_id=order.id,
            description=f"Deleted Order Bill {order.bill_no} Token {order.token_no} ({name})"
            " via Edit Orders",
            metadata_=metadata | {"customerDueAfter": after},
        )
    )
    db.delete(order)
    return before, after


def _move_figures(db: Session, order: Order, others: list[Order], *, was_primary: bool) -> Order:
    """Give a finished item's weights, due and payments to the next finished row."""
    done = [row for row in others if row.status in DONE]
    if not done:
        # An unfinished row cannot hold them: completing it would overwrite them.
        raise HTTPException(
            409, "This is the only finished item of the bill. Finish or delete the others first."
        )
    heir = primary_row(done)
    # Added, not copied: the next row may already hold the weight of its own batch.
    for field in ("finished_weight", "wastage", "total_weight"):
        both = to_decimal(getattr(heir, field)) + to_decimal(getattr(order, field))
        setattr(heir, field, float(both))
    if was_primary:
        heir.order_balance = order.order_balance
        heir.original_balance = order.original_balance
        heir.gold_returned_immediately = order.gold_returned_immediately
    db.execute(
        update(DuePayment)
        .where(DuePayment.related_order_id == order.id)
        .values(related_order_id=heir.id)
    )
    return heir
