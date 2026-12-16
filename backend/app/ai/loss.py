"""Which bills lost more or less gold than usual. Plain statistics, no AI.

Loss = wastage as a share of the gold used (finished weight + wastage), for each finished bill.
Normal = between Q1 - 1.5 x IQR and Q3 + 1.5 x IQR, the usual box plot rule. The middle half of
the bills sets it, so one very bad bill cannot widen its own limits.
"""

from collections import defaultdict
from datetime import date
from decimal import Decimal
from statistics import mean, quantiles
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.shop import grams, group_bills, last_day
from app.models import Order
from app.services.bills import DONE, is_done, primary_row
from app.services.order_queries import orders_for_bill
from app.services.weight_calc import to_decimal

# With fewer bills there is no meaningful "usual".
MIN_BILLS = 8
SEVERAL = "several"


class Range(BaseModel):
    based_on: str
    bills: int
    from_percent: str
    to_percent: str


class UnusualBill(BaseModel):
    bill_no: str
    token_no: int
    order_id: str
    finished_on: date | None
    customer: str
    model: str
    employee: str
    gold_used_grams: str
    wastage_grams: str
    loss_percent: str
    verdict: Literal["higher than usual", "lower than usual"]
    normal_range: Range


class GroupLoss(BaseModel):
    name: str
    bills: int
    wastage_grams: str
    average_loss_percent: str


class LossReport(BaseModel):
    finished_from: date | None
    finished_to: date | None
    bills_checked: int
    # False: too few finished bills to say what is usual, so nothing is marked.
    enough_bills: bool
    unusual_bills: list[UnusualBill]
    by_employee: list[GroupLoss]
    by_model: list[GroupLoss]


class _Loss:
    def __init__(self, rows: list[Order]):
        self.first = primary_row(rows)
        self.wastage = sum((to_decimal(row.wastage) for row in rows), Decimal(0))
        self.used = self.wastage + sum(to_decimal(row.finished_weight) for row in rows)
        self.percent = self.wastage / self.used * 100 if self.used > 0 else None
        # None for bills finished before the date was saved: they count for what is usual,
        # but belong to no period.
        self.day = last_day(row.completed_at for row in rows)
        # A bill is weighed as a whole, so its loss belongs to one model or employee only if
        # all items share it.
        self.model = _shared(row.model.name if row.model else "no model" for row in rows)
        self.employee = _shared(row.employee.name if row.employee else "nobody" for row in rows)


def _shared(names) -> str:
    different = set(names)
    return different.pop() if len(different) == 1 else SEVERAL


def get_loss_report(
    db: Session, finished_from: date | None = None, finished_to: date | None = None
) -> LossReport:
    """Unusual bills finished in the period, compared with all finished bills."""
    orders = orders_for_bill(
        db, Order.bill_no.in_(select(Order.bill_no).where(Order.status.in_(DONE)))
    )
    losses = [_Loss(rows) for rows in group_bills(orders) if is_done(rows)]
    losses = [loss for loss in losses if loss.percent is not None]
    by_model = defaultdict(list)
    for loss in losses:
        if loss.model != SEVERAL:
            by_model[loss.model].append(loss)
    ranges = {
        name: _normal(f"bills with {name}", group)
        for name, group in by_model.items()
        if len(group) >= MIN_BILLS
    }
    overall = _normal("all bills", losses) if len(losses) >= MIN_BILLS else None

    period = [
        loss
        for loss in losses
        if (finished_from is None or (loss.day and loss.day >= finished_from))
        and (finished_to is None or (loss.day and loss.day <= finished_to))
    ]
    unusual = []
    for loss in period:
        normal = ranges.get(loss.model, overall)
        if normal and not normal[0] <= loss.percent <= normal[1]:
            unusual.append((loss, normal))
    unusual.sort(key=lambda pair: pair[0].percent, reverse=True)
    return LossReport(
        finished_from=finished_from,
        finished_to=finished_to,
        bills_checked=len(period),
        enough_bills=overall is not None,
        unusual_bills=[_unusual(loss, *normal) for loss, normal in unusual],
        by_employee=_groups(period, "employee"),
        by_model=_groups(period, "model"),
    )


def _normal(based_on: str, losses: list[_Loss]) -> tuple[Decimal, Decimal, Range]:
    q1, _, q3 = quantiles((loss.percent for loss in losses), n=4, method="inclusive")
    low, high = max(q1 - (q3 - q1) * 3 / 2, Decimal(0)), q3 + (q3 - q1) * 3 / 2
    return (
        low,
        high,
        Range(
            based_on=based_on,
            bills=len(losses),
            from_percent=f"{low:.2f}",
            to_percent=f"{high:.2f}",
        ),
    )


def _unusual(loss: _Loss, low: Decimal, high: Decimal, normal: Range) -> UnusualBill:
    return UnusualBill(
        bill_no=loss.first.bill_no,
        token_no=loss.first.token_no,
        order_id=loss.first.id,
        finished_on=loss.day,
        customer=loss.first.customer.name,
        model=loss.model,
        employee=loss.employee,
        gold_used_grams=grams(loss.used),
        wastage_grams=grams(loss.wastage),
        loss_percent=f"{loss.percent:.2f}",
        verdict="higher than usual" if loss.percent > high else "lower than usual",
        normal_range=normal,
    )


def _groups(losses: list[_Loss], field: str) -> list[GroupLoss]:
    """Highest average first. Bills shared by several are left out: nobody can split them."""
    groups = defaultdict(list)
    for loss in losses:
        if getattr(loss, field) != SEVERAL:
            groups[getattr(loss, field)].append(loss)
    ranked = sorted(groups.items(), key=lambda g: (-mean(x.percent for x in g[1]), g[0]))
    return [
        GroupLoss(
            name=name,
            bills=len(group),
            wastage_grams=grams(sum(loss.wastage for loss in group)),
            average_loss_percent=f"{mean(loss.percent for loss in group):.2f}",
        )
        for name, group in ranked
    ]
