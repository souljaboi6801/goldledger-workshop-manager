"""Golden test: a bill saved through the API keeps the weight that v1 calculated.

fixtures/v1_bill_weights.json holds [touch, fineness, type, purity, weight] of generated demo
bills, with the weights as v1's own TypeScript stored them. The test writes the bills to a
throwaway Postgres, so nobody's manual entries in gold-due-dev can change the result.
"""

import json
from pathlib import Path

from sqlalchemy import select

from app.models import Order
from app.services.weight_calc import calc_weight

BILLS = json.loads((Path(__file__).parent / "fixtures/v1_bill_weights.json").read_text("utf-8"))


def test_saved_weights_match_v1(admin, people, local_db):
    assert {kind for _, _, kind, _, _ in BILLS} == {"half", "full", "purity"}
    for token, (touch, fineness, kind, purity, weight) in enumerate(BILLS, start=1):
        item = {"touchValue": touch, "fineness": fineness, "touchType": kind, "weight": weight}
        body = {
            "customerId": people["customer"],
            "tokenNo": token,
            "billNo": f"W-{token}",
            "items": [item | ({"customPurity": purity} if purity else {})],
        }
        assert admin.post("/orders/bulk-submit", json=body).status_code == 200

    saved = local_db.scalars(select(Order).order_by(Order.token_no)).all()
    calculated = [
        float(calc_weight(o.touch_value, o.fineness, o.touch_type, o.custom_purity)) for o in saved
    ]
    assert [o.weight for o in saved] == calculated == [weight for *_, weight in BILLS]
