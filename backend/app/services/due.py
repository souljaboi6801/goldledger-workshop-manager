"""Live due of one order row, ported from frontend/lib/order-due.ts.

Positive = the customer owes the shop. Negative = the shop owes the customer.
"""

from decimal import Decimal

from app.models import Order
from app.services.weight_calc import to_decimal

# Smaller than this is float noise, not gold (same limit as the old delete route).
NOISE = Decimal("0.0005")
# A due below this counts as settled. Same limit as isSettled in frontend/lib/order-due.ts.
SETTLED = Decimal("0.001")


def live_due(order: Order) -> Decimal:
    """Balance fixed at completion, minus the payments linked to this row.

    Call it on the primary row of a bill: the other rows store 0.
    """
    if order.gold_returned_immediately:
        return Decimal(0)
    stored = order.original_balance
    anchor = to_decimal(order.order_balance if stored is None else stored)
    paid = sum((to_decimal(p.amount_paid) for p in order.due_payments), Decimal(0))
    return anchor - paid if anchor > 0 else anchor + paid
