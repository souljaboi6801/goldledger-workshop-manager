"""Reports and the dashboard chart. Read only. Days, months and years are in UTC, as in v1."""

from datetime import date, datetime, time
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import extract, func, select
from sqlalchemy.orm import Session, selectinload

from app.db import get_db
from app.models import Customer, DuePayment, Employee, Expense, Order
from app.models.base import utcnow
from app.schemas.common import ClientDate, DataResponse
from app.schemas.orders import OrderForBill, OrderFull
from app.schemas.reports import (
    CustomerTotals,
    DueDetail,
    DueRow,
    DueTrend,
    EmployeeTotals,
    MonthTotals,
    PaymentRecord,
    ReportOrder,
)
from app.services.bills import DONE
from app.services.due import SETTLED, live_due
from app.services.order_queries import orders_for_bill

router = APIRouter(tags=["reports"])
Db = Annotated[Session, Depends(get_db)]
Year = Annotated[int | None, Query(ge=1, le=9998)]

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
_END_OF_DAY = time(23, 59, 59, 999_000)


@router.get(
    "/reports",
    response_model=DataResponse[
        list[ReportOrder] | list[CustomerTotals] | list[EmployeeTotals] | list[MonthTotals]
    ],
)
def report(
    db: Db,
    type: str = "",
    status: str = "all",
    customer_id: Annotated[str, Query(alias="customerId")] = "",
    start: Annotated[ClientDate, Query(alias="startDate")] = None,
    end: Annotated[ClientDate, Query(alias="endDate")] = None,
    year: Year = None,
):
    """One address for four reports, as in v1: monthly, top-customers, employee, or orders."""
    if type == "monthly":
        return {"data": _monthly(db, year or utcnow().year)}
    if type == "top-customers":
        return {"data": _totals(db, Customer, Order.customer_id, "customer")}
    if type == "employee":
        return {"data": _totals(db, Employee, Order.employee_id, "employee")}

    query = select(Order).options(
        selectinload(Order.customer),
        selectinload(Order.model),
        selectinload(Order.employee),
        selectinload(Order.due_payments),
    )
    if status != "all":
        query = query.where(Order.status == status)
    if customer_id:
        query = query.where(Order.customer_id == customer_id)
    if start:
        query = query.where(Order.rec_date >= start)
    if end:
        query = query.where(Order.rec_date <= end)
    return {"data": db.scalars(query.order_by(Order.rec_date.desc(), Order.id)).all()}


def _monthly(db: Session, year: int) -> list[dict]:
    """Making charges, expenses and new dues of each month."""

    def by_month(when, *sums, where=()) -> dict:
        month = extract("month", when)
        rows = db.execute(
            select(month, *(func.sum(column) for column in sums))
            .where(when >= datetime(year, 1, 1), when < datetime(year + 1, 1, 1), *where)
            .group_by(month)
        )
        return {int(row[0]): row[1:] for row in rows}

    orders = by_month(
        Order.updated_at,
        Order.making_charges,
        Order.order_balance,
        where=[Order.status.in_(DONE)],
    )
    expenses = by_month(Expense.date, Expense.amount)
    data = []
    for number, name in enumerate(MONTHS, start=1):
        revenue, due = orders.get(number, (0, 0))
        [expense] = expenses.get(number, (0,))
        # v1's spelling in this report only.
        name = "Sept" if name == "Sep" else name
        data.append({"month": name, "revenue": revenue, "expense": expense, "due": due})
    return data


def _totals(db: Session, owner: type[Customer] | type[Employee], column, name: str) -> list[dict]:
    """Orders and making charges per customer or employee, highest charges first."""
    charges = func.sum(Order.making_charges)
    rows = db.execute(
        select(column, func.count(), charges).group_by(column).order_by(charges.desc(), column)
    ).all()
    owners = {row.id: row for row in db.scalars(select(owner))}
    return [
        {
            f"{name}_id": owner_id,
            "count": {"id": count},
            "sum": {"making_charges": total},
            name: owners.get(owner_id),
        }
        for owner_id, count, total in rows
    ]


@router.get("/reports/delivery", response_model=DataResponse[list[OrderFull]])
def delivery_report(
    db: Db,
    from_: Annotated[date | None, Query(alias="from")] = None,
    to: date | None = None,
    overdue: bool = False,
):
    """Orders by expected delivery date. overdue: the date has passed, not delivered yet."""
    due_on = Order.expected_delivery
    query = select(Order).where(due_on.is_not(None))
    if overdue:
        today = datetime.combine(utcnow(), time.min)
        query = query.where(due_on < today, Order.status != "delivered")
    else:
        if from_:
            query = query.where(due_on >= datetime.combine(from_, time.min))
        if to:
            query = query.where(due_on <= datetime.combine(to, _END_OF_DAY))
    query = query.options(
        selectinload(Order.customer), selectinload(Order.model), selectinload(Order.employee)
    )
    return {"data": db.scalars(query.order_by(due_on, Order.id)).all()}


@router.get("/reports/receiving-pending", response_model=DataResponse[list[OrderForBill]])
def receiving_pending_report(db: Db):
    return {"data": orders_for_bill(db, Order.status.in_(["receiving", "pending"]))}


@router.get("/reports/due", response_model=DataResponse[list[DueRow]])
def due_report(db: Db, filter: Literal["all", "pending", "cleared"] = "all"):
    """One row per bill that had a due. The balance follows the same rule as the bill."""
    rows = []
    for order in orders_for_bill(db, Order.status.in_(DONE) & (Order.order_balance != 0)):
        balance = live_due(order)
        pending = abs(balance) >= SETTLED
        if filter != "all" and pending != (filter == "pending"):
            continue
        payments = order.due_payments
        rows.append(
            {
                "id": order.id,
                "token_no": order.token_no,
                "bill_no": order.bill_no,
                "customer_name": order.customer.name,
                "customer_code": order.customer.customer_code,
                "original_due": order.order_balance,
                "total_paid": sum(p.amount_paid for p in payments),
                "current_balance": float(balance),
                "last_payment_date": payments[-1].paid_at if payments else None,
                "order": order,
            }
        )
    return {"data": rows}


@router.get("/reports/due-detail", response_model=DueDetail)
def due_detail_report(db: Db):
    """Customers who owe the shop, with their bills and payments."""
    customers = db.scalars(
        select(Customer)
        .where(Customer.total_due > 0)
        .options(
            selectinload(Customer.orders).selectinload(Order.model),
            selectinload(Customer.due_payments),
        )
        .order_by(Customer.total_due.desc(), Customer.id)
    ).all()
    data = []
    for customer in customers:
        orders = [o for o in customer.orders if o.order_balance != 0 and o.status in DONE]
        # Sorted by id first, so equal times keep a fixed order.
        orders.sort(key=lambda o: o.id)
        orders.sort(key=lambda o: o.created_at, reverse=True)
        payments = sorted(customer.due_payments, key=lambda p: p.id)
        payments.sort(key=lambda p: p.paid_at, reverse=True)
        data.append(
            {column.key: getattr(customer, column.key) for column in Customer.__mapper__.columns}
            | {"orders": orders, "due_payments": payments}
        )
    month_start = datetime.combine(utcnow().replace(day=1), time.min)
    collected = db.scalar(
        select(func.sum(DuePayment.amount_paid)).where(
            DuePayment.paid_at >= month_start, DuePayment.amount_paid > 0
        )
    )
    return {
        "data": data,
        "summary": {
            "total_outstanding": sum(customer.total_due for customer in customers),
            "customers_with_due": len(customers),
            "oldest_due": min((o.created_at for c in data for o in c["orders"]), default=None),
            "collected_this_month": collected or 0,
        },
    }


@router.get("/reports/due-payments", response_model=DataResponse[list[PaymentRecord]])
def due_payments_report(db: Db):
    payments = db.scalars(
        select(DuePayment)
        .options(selectinload(DuePayment.customer), selectinload(DuePayment.related_order))
        .order_by(DuePayment.paid_at.desc(), DuePayment.id)
    )
    return {"data": payments.all()}


@router.get("/dashboard/due-trend", response_model=DueTrend)
def due_trend(db: Db, year: Year = None):
    """What is still owed today, both ways, by the month the order was created."""
    year = year or utcnow().year
    orders = db.scalars(
        select(Order)
        .where(
            Order.status.in_(DONE),
            Order.created_at >= datetime(year, 1, 1),
            Order.created_at < datetime(year + 1, 1, 1),
        )
        .options(selectinload(Order.due_payments))
    )
    months = [{"month": name, "customers_owe": 0.0, "shop_owes": 0.0} for name in MONTHS]
    for order in orders:
        due = live_due(order)
        if abs(due) >= SETTLED:
            side = "customers_owe" if due > 0 else "shop_owes"
            months[order.created_at.month - 1][side] += float(abs(due))
    return {
        "data": months,
        "total_customers_owe": sum(month["customers_owe"] for month in months),
        "total_shop_owes": sum(month["shop_owes"] for month in months),
    }
