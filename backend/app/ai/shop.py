"""What the AI may look up. Plain Python: every number is worked out here, never by the model.

Weights are text with 3 decimals and a due always says who owes, so the model has nothing to
round and no minus sign to misread. Phone numbers are left out on purpose: the model does not
need them, and what it never sees it cannot repeat. Nothing here writes to the database.
"""

import re
from collections import defaultdict
from collections.abc import Iterable
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from difflib import get_close_matches
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import Customer, DuePayment, Order
from app.services.bills import is_done, primary_row
from app.services.due import SETTLED, live_due
from app.services.order_queries import orders_for_bill
from app.services.weight_calc import to_decimal

SHOP_TIME = ZoneInfo("Asia/Kolkata")
MAX_CUSTOMERS = 5
MAX_BILLS = 10
NO_CUSTOMER = "No customer found. Say so and ask: create a new customer?"

Status = Literal["receiving", "pending", "processing", "completed", "delivered"]


class Due(BaseModel):
    grams: str
    who_owes: Literal["customer owes shop", "shop owes customer", "nobody, settled"]


class CustomerFound(BaseModel):
    customer_id: str
    customer_code: str | None
    name: str
    city: str | None
    total_due: Due


class CustomersFound(BaseModel):
    total_found: int
    # True: nobody matched exactly, these names only look similar. Ask before using one.
    similar_names_only: bool
    customers: list[CustomerFound]
    # Only when nobody matched, so the model cannot hint at a record that is not there.
    note: str | None = None


class Item(BaseModel):
    order_id: str
    model: str | None
    status: str
    employee: str | None
    length: str | None
    expected_delivery: date | None


class Bill(BaseModel):
    bill_no: str
    token_no: int
    customer_id: str
    customer: str
    received_on: date
    # None: not yet, or not known for old bills.
    finished_on: date | None
    delivered_on: date | None
    status: str
    gold_received_grams: str
    finished_grams: str | None
    wastage_grams: str | None
    # None until every item is finished: the due is not known before that.
    due: Due | None
    overdue: bool
    items: list[Item]


class Bills(BaseModel):
    total_found: int
    # The newest ones, if there are too many to list.
    bills: list[Bill]
    # Only when the list is cut short, so a model does not count the listed bills.
    note: str | None = None


def bills_found(groups: list[list[Order]]) -> Bills:
    shown = groups[:MAX_BILLS]
    note = None
    if len(groups) > len(shown):
        note = f"{len(groups)} bills found, only the newest {len(shown)} listed."
    return Bills(total_found=len(groups), bills=[_bill(rows) for rows in shown], note=note)


class CustomerDues(BaseModel):
    customer: CustomerFound
    open_bills: list[Bill]


class DailySummary(BaseModel):
    day: date
    bills_received: int
    gold_received_grams: str
    # Counted on the day the last item of a bill was finished or handed over.
    bills_finished: int
    bills_delivered: int
    payments: int
    gold_paid_by_customers_grams: str
    gold_returned_by_shop_grams: str
    # How things are now, not on that day.
    items_now: dict[Status, int]
    overdue_bills_now: int
    customers_who_owe: int
    customers_owe_grams: str
    customers_shop_owes: int
    shop_owes_grams: str


def grams(value: Decimal | float | None) -> str:
    return f"{to_decimal(value):.3f}"


def describe_due(value: Decimal | float) -> Due:
    """Same limit and same direction as describeDue in frontend/lib/order-due.ts."""
    due = to_decimal(value)
    if abs(due) < SETTLED:
        return Due(grams="0.000", who_owes="nobody, settled")
    side = "customer owes shop" if due > 0 else "shop owes customer"
    return Due(grams=grams(abs(due)), who_owes=side)


def today() -> date:
    return datetime.now(SHOP_TIME).date()


def shop_day(moment: datetime) -> date:
    """The day in the shop. The database stores UTC without a timezone."""
    return moment.replace(tzinfo=UTC).astimezone(SHOP_TIME).date()


def last_day(moments: Iterable[datetime | None]) -> date | None:
    """The day the last item was ready. None if any item has no date yet."""
    known = list(moments)
    return None if None in known else shop_day(max(known))


def day_start(day: date) -> datetime:
    """When a shop day begins, as the database stores it."""
    start = datetime.combine(day, time.min, SHOP_TIME)
    return start.astimezone(UTC).replace(tzinfo=None)


def group_bills(orders: list[Order]) -> list[list[Order]]:
    """Rows of the same bill together, in the order the bills first appear."""
    groups: dict[tuple[str, int], list[Order]] = defaultdict(list)
    for order in orders:
        groups[order.bill_no, order.token_no].append(order)
    return list(groups.values())


# Tamil case endings typed after a name: "Gowri S ku", "Ramesh Babu-oda", "Meena A kitta".
_NAME_ENDING = re.compile(r"(?:\s+|-)(?:ku|kku|ukku|ikku|oda|kitta|kitte|udaya)$", re.I)


def plain_name(text: str) -> str:
    """A name without a Tamil case ending the model copied from the message."""
    text = " ".join(text.split())
    stripped = _NAME_ENDING.sub("", text)
    return stripped or text


def search_customer(db: Session, query: str) -> CustomersFound:
    """Find customers by name, area, phone or customer number."""
    text = plain_name(query)
    found, similar = [], False
    if text:
        found = db.scalars(
            select(Customer)
            .where(
                or_(
                    Customer.name.icontains(text, autoescape=True),
                    Customer.city.icontains(text, autoescape=True),
                    Customer.phone == text,
                    Customer.customer_code == text,
                )
            )
            .order_by(Customer.name, Customer.id)
        ).all()
    if text and not found:
        found = _similar_names(db, text)
        similar = bool(found)
    return CustomersFound(
        total_found=len(found),
        similar_names_only=similar,
        customers=[customer_found(row) for row in found[:MAX_CUSTOMERS]],
        note=None if found else NO_CUSTOMER,
    )


def _similar_names(db: Session, text: str) -> list[Customer]:
    """For spoken or Tanglish spellings, such as "Murugen" for "Murugan K"."""
    wanted = text.lower()
    rows = db.scalars(select(Customer).order_by(Customer.name, Customer.id)).all()
    return [
        row
        for row in rows
        if get_close_matches(wanted, [row.name.lower(), *row.name.lower().split()], 1, 0.75)
    ]


def customer_found(row: Customer) -> CustomerFound:
    return CustomerFound(
        customer_id=row.id,
        customer_code=row.customer_code,
        name=row.name,
        city=row.city,
        total_due=describe_due(row.total_due),
    )


def get_customer_dues(db: Session, customer_id: str) -> CustomerDues | None:
    """A customer's total and the finished bills that are not settled. None: no such customer."""
    customer = db.get(Customer, customer_id)
    if customer is None:
        return None
    bills = [
        _bill(rows) for rows in group_bills(orders_for_bill(db, Order.customer_id == customer_id))
    ]
    return CustomerDues(
        customer=customer_found(customer),
        open_bills=[b for b in bills if b.due and b.due.who_owes != "nobody, settled"],
    )


def get_order(db: Session, bill_no: str) -> Bills:
    """One bill with all its items. Old bills can share a number, so there can be several."""
    bills = [
        _bill(rows) for rows in group_bills(orders_for_bill(db, Order.bill_no == bill_no.strip()))
    ]
    shown = bills[:MAX_BILLS]
    note = (
        f"{len(bills)} bills found, only {len(shown)} listed." if len(bills) > len(shown) else None
    )
    return Bills(total_found=len(bills), bills=shown, note=note)


def list_orders(
    db: Session,
    *,
    status: Status | None = None,
    customer_id: str | None = None,
    received_from: date | None = None,
    received_to: date | None = None,
    overdue_only: bool = False,
) -> Bills:
    """Bills that match every given filter, newest first. Both dates are included."""
    wanted = select(Order.bill_no, Order.token_no)
    if status:
        wanted = wanted.where(Order.status == status)
    if customer_id:
        wanted = wanted.where(Order.customer_id == customer_id)
    if received_from:
        wanted = wanted.where(Order.rec_date >= day_start(received_from))
    if received_to:
        wanted = wanted.where(Order.rec_date < day_start(received_to + timedelta(days=1)))
    if overdue_only:
        wanted = wanted.where(*_overdue())
    keys = set(db.execute(wanted).tuples())
    if not keys:
        return Bills(total_found=0, bills=[])
    # All items of those bills, so that a half-finished bill does not look finished.
    orders = orders_for_bill(db, Order.bill_no.in_({bill_no for bill_no, _ in keys}))
    groups = [g for g in group_bills(orders) if (g[0].bill_no, g[0].token_no) in keys]
    groups.sort(key=lambda rows: (rows[0].rec_date, rows[0].token_no), reverse=True)
    return bills_found(groups)


def get_daily_summary(db: Session, day: date) -> DailySummary:
    """What happened on one day, and how the shop stands now."""
    start, end = day_start(day), day_start(day + timedelta(days=1))
    received = group_bills(orders_for_bill(db, (Order.rec_date >= start) & (Order.rec_date < end)))
    touched = [
        _bill(rows)
        for rows in group_bills(
            orders_for_bill(
                db,
                Order.bill_no.in_(
                    select(Order.bill_no).where(
                        or_(
                            (Order.completed_at >= start) & (Order.completed_at < end),
                            (Order.delivered_at >= start) & (Order.delivered_at < end),
                        )
                    )
                ),
            )
        )
    ]
    payments = db.scalars(
        select(DuePayment).where(DuePayment.paid_at >= start, DuePayment.paid_at < end)
    ).all()
    paid = returned = Decimal(0)
    for payment in payments:
        # The customer's due went down: gold came in. It went up: the shop gave gold back.
        change = to_decimal(payment.balance_due) - to_decimal(payment.previous_due)
        if change < 0:
            paid -= change
        else:
            returned += change
    counts = {
        row[0]: row[1]
        for row in db.execute(select(Order.status, func.count()).group_by(Order.status))
    }
    overdue = set(db.execute(select(Order.bill_no, Order.token_no).where(*_overdue())).tuples())
    dues = [to_decimal(due) for due in db.scalars(select(Customer.total_due))]
    owe = [due for due in dues if due >= SETTLED]
    owed = [-due for due in dues if due <= -SETTLED]
    return DailySummary(
        day=day,
        bills_received=len(received),
        gold_received_grams=grams(
            sum((to_decimal(primary_row(rows).weight) for rows in received), Decimal(0))
        ),
        bills_finished=sum(bill.finished_on == day for bill in touched),
        bills_delivered=sum(bill.delivered_on == day for bill in touched),
        payments=len(payments),
        gold_paid_by_customers_grams=grams(paid),
        gold_returned_by_shop_grams=grams(returned),
        items_now={name: counts.get(name, 0) for name in Status.__args__},
        overdue_bills_now=len(overdue),
        customers_who_owe=len(owe),
        customers_owe_grams=grams(sum(owe, Decimal(0))),
        customers_shop_owes=len(owed),
        shop_owes_grams=grams(sum(owed, Decimal(0))),
    )


def _overdue() -> tuple:
    # A delivery date is stored as midnight UTC of that day, whatever the timezone.
    return (
        Order.expected_delivery < datetime.combine(today(), time.min),
        Order.status != "delivered",
    )


def _bill(rows: list[Order]) -> Bill:
    first, done = primary_row(rows), is_done(rows)
    statuses = {row.status for row in rows}
    finished = [row for row in rows if row.finished_weight is not None]
    late = [
        row
        for row in rows
        if row.expected_delivery
        and row.expected_delivery.date() < today()
        and row.status != "delivered"
    ]
    return Bill(
        bill_no=first.bill_no,
        token_no=first.token_no,
        customer_id=first.customer_id,
        customer=first.customer.name,
        received_on=shop_day(first.rec_date),
        finished_on=last_day(row.completed_at for row in rows),
        delivered_on=last_day(row.delivered_at for row in rows),
        status=statuses.pop() if len(statuses) == 1 else "items at different stages",
        gold_received_grams=grams(first.weight),
        finished_grams=grams(sum(to_decimal(r.finished_weight) for r in finished))
        if finished
        else None,
        wastage_grams=grams(sum(to_decimal(r.wastage) for r in finished)) if finished else None,
        due=describe_due(live_due(first)) if done else None,
        overdue=bool(late),
        items=[
            Item(
                order_id=row.id,
                model=row.model.name if row.model else None,
                status=row.status,
                employee=row.employee.name if row.employee else None,
                length=f"{row.length} {row.length_unit}" if row.length else None,
                expected_delivery=row.expected_delivery and row.expected_delivery.date(),
            )
            for row in sorted(rows, key=lambda row: row.id)
        ],
    )
