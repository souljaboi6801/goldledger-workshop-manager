"""Golden test: every weight stored in gold-due-dev must equal our recalculation."""

import pytest
from sqlalchemy import select

from app.models import Order
from app.services.weight_calc import calc_weight

pytestmark = pytest.mark.db


def test_every_stored_order_weight_matches(db_conn):
    rows = db_conn.execute(
        select(
            Order.id,
            Order.weight,
            Order.touch_value,
            Order.fineness,
            Order.touch_type,
            Order.custom_purity,
        )
    ).all()
    assert rows, "no orders found: seed the demo data first"
    assert {row.touch_type for row in rows} >= {"half", "full", "purity"}

    mismatches = [
        (row.id, row.weight, calculated)
        for row in rows
        if (
            calculated := float(
                calc_weight(row.touch_value, row.fineness, row.touch_type, row.custom_purity)
            )
        )
        != row.weight
    ]
    assert mismatches == []
