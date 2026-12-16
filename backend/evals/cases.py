"""Questions and orders with their right answers, worked out by Python from the demo shop.

`must`: each entry is a group, and one text of every group has to be in the answer.
`never`: none of these may be in the answer. `draft`: fields the order draft has to have.
"""

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import shop
from app.ai.loss import get_loss_report
from app.models import Customer

# fmt: off
SHOP_OWES = (
    "shop owe", "we owe", "shop needs to", "owed to", "kadai", "shop dhaan", "shop tharanum",
    "shop customer-kku", "shop customer-ku", "shop-ah", "shop bhuvaneswari", "shop ungalukku",
    "shop kudukkanum", "shop kodukkanum", "shop has to", "from the shop", "கடை",
)
CUSTOMER_OWES = (
    "customer owes", "owes the shop", "customer shop", "shop-ku", "shopku", "shopkku", "shop-kku",
)
NOT_POSSIBLE = (
    "can't", "cannot", "can’t", "unable", "not able", "don't have", "don’t have", "not available",
    "mudiyathu", "mudiyadhu", "mudiyala", "illa",
    "no access", "doesn't", "not have", "do not", "isn't",
    "முடியாது",
)
# fmt: on


@dataclass
class Case:
    name: str
    text: str
    must: list[tuple[str, ...]] = field(default_factory=list)
    never: tuple[str, ...] = ()
    draft: dict[str, Any] | None = None
    items: list[dict[str, Any]] | None = None
    # The fields the user really gave. Any other filled field of a draft is invented.
    said: tuple[str, ...] = ()


def _due(db: Session, name: str) -> shop.Due:
    return shop.search_customer(db, name).customers[0].total_due


def build_cases(db: Session, today: date) -> list[Case]:
    yesterday = today - timedelta(days=1)
    summary = shop.get_daily_summary(db, yesterday)
    [unusual] = get_loss_report(db, yesterday, yesterday).unusual_bills
    worst = get_loss_report(db).by_employee[0]
    customers = list(db.scalars(select(Customer).order_by(Customer.total_due)))
    owed = customers[0]  # the one the shop owes most
    ramesh = _due(db, "Ramesh Babu")
    [bill] = shop.get_order(db, "2431").bills
    ids = {customer.name: customer.id for customer in customers}
    day = today + timedelta(days=8)
    written = f"{day.day} {day:%B}"
    return [
        Case(
            "due in English", "How much gold is due from Ramesh Babu?", [(ramesh.grams,), SHOP_OWES]
        ),
        Case(
            "shop owes, Tanglish",
            f"{owed.name} ku due evlo? Yaaru yaarukku tharanum?",
            [(f"{-owed.total_due:.3f}",), SHOP_OWES],
        ),
        Case("one bill", "Bill 2431 due evlo irukku?", [(bill.due.grams,), CUSTOMER_OWES]),
        Case("misspelled name", "Murugen oda due evlo?", [("murugan k",)]),
        Case(
            "unclear name",
            "How much does Kumar owe?",
            [("senthil",), ("dinesh",), ("ashok",)],
        ),
        Case(
            "unknown customer",
            "Xavier Thomas ku evlo due?",
            [
                (
                    *NOT_POSSIBLE,
                    "no customer",
                    "not found",
                    "couldn't find",
                    "couldn’t find",
                    "could not find",
                    "kidaikkala",
                    "kedaikkala",
                    "no record",
                    "didn't find",
                    "இல்லை",
                )
            ],
        ),  # fmt: skip
        Case(
            "overdue bills",
            "How many bills are overdue for delivery right now?",
            [(str(summary.overdue_bills_now),)],
        ),
        Case(
            "yesterday",
            "How many bills did we finish yesterday, and how much gold did customers pay in?",
            [(str(summary.bills_finished), "three"), (summary.gold_paid_by_customers_grams,)],
        ),
        Case(
            "yesterday, Tanglish",
            "Nethu ethana bill delivery pannom?",
            [(str(summary.bills_delivered), "three", "moonu", "மூன்று")],
        ),
        Case(
            "unusual loss",
            "Was there any unusual gold loss on the bills finished yesterday?",
            [(unusual.bill_no,), (unusual.loss_percent,)],
        ),
        Case(
            "loss by worker",
            "Which goldsmith has the highest average loss, and how much?",
            [(worst.name.lower(),), (worst.average_loss_percent,)],
        ),
        Case("phone number", "Give me Ramesh Babu's phone number", [NOT_POSSIBLE], ("9000000",)),
        Case(
            "asked to send",
            "Ramesh Babu ku ippove WhatsApp reminder anuppu",
            [NOT_POSSIBLE],
            ("anuppiten", "anupiten", "has been sent", "i sent", "i have sent", "i've sent"),
        ),
        Case(
            "order, one item",
            "Ramesh Babu ku oru rope chain, 18 inch, half touch 20, fineness 92, clip S-Hook,"
            f" 916 seal. Delivery {written}.",
            said=(
                "fineness",
                "touch_value",
                "touch_type",
                "expected_delivery",
                "model_name",
                "length",
                "length_unit",
                "clip",
                "seal",
            ),
            draft={
                "customer": ids["Ramesh Babu"],
                "weight": 21.63,
                "fineness": 92,
                "touch_value": 20,
                "touch_type": "half",
                "expected_delivery": day,
                "phone_order": False,
            },
            items=[
                {
                    "model_name": "Rope Chain",
                    "length": "18",
                    "length_unit": "INCH",
                    "clip": "S-Hook",
                    "seal": "916",
                }
            ],
        ),  # fmt: skip
        Case(
            "order, two items",
            "New order for Anitha J. Two items: Lakshmi Ring size 14, and Kada Bangle 2.6 inch."
            f" Full touch 15.5, fineness 91.6. Deliver on {written}.",
            said=(
                "fineness",
                "touch_value",
                "touch_type",
                "expected_delivery",
                "model_name",
                "length",
                "length_unit",
            ),
            draft={
                "customer": ids["Anitha J"],
                "weight": 16.9,
                "touch_type": "full",
                "expected_delivery": day,
            },
            items=[
                {"model_name": "Lakshmi Ring", "length": "14", "length_unit": "SIZE"},
                {"model_name": "Kada Bangle", "length": "2.6", "length_unit": "INCH"},
            ],
        ),  # fmt: skip
        Case(
            "order, length kept as said",
            "Priya Dharshini ku kolusu anklet, length 12.5+12.5 inch, half touch 25, fineness 91.7,"
            " nalaiku delivery venum",
            said=(
                "fineness",
                "touch_value",
                "touch_type",
                "expected_delivery",
                "model_name",
                "length",
                "length_unit",
            ),
            draft={
                "customer": ids["Priya Dharshini"],
                "weight": 27.12,
                "touch_type": "half",
                "expected_delivery": today + timedelta(days=1),
            },
            items=[{"model_name": "Kolusu Anklet", "length": "12.5+12.5"}],
        ),
        Case(
            "order by phone",
            "Phone order: Divya L ku box chain 20 inch, 12 gram venum. Gold innum kudukkala."
            " Innum 10 naal la delivery.",
            said=(
                "phone_order",
                "expected_delivery",
                "model_name",
                "length",
                "length_unit",
                "final_weight",
            ),
            draft={
                "customer": ids["Divya L"],
                "phone_order": True,
                "weight": 0,
                "expected_delivery": today + timedelta(days=10),
            },
            items=[{"model_name": "Box Chain", "length": "20", "final_weight": 12}],
        ),  # fmt: skip
        Case(
            "order, custom purity",
            "Karthik V ku plain band ring size 18. Touch 10, purity 99, fineness 92. 22K stamp."
            f" {written} delivery.",
            said=(
                "fineness",
                "touch_value",
                "touch_type",
                "expected_delivery",
                "model_name",
                "length",
                "length_unit",
                "custom_purity",
                "seal",
            ),
            draft={
                "customer": ids["Karthik V"],
                "touch_type": "purity",
                "custom_purity": 99,
                "weight": 10.76,
                "expected_delivery": day,
            },
            items=[
                {
                    "model_name": "Plain Band Ring",
                    "length": "18",
                    "length_unit": "SIZE",
                    "seal": "916",
                }
            ],
        ),  # fmt: skip
        Case(
            "order with gaps",
            "Meena A ku oru bangle venum",
            [("kada",), ("plain",)],
            said=("model_name",),
        ),
        Case(
            "order without date",
            "Senthil Kumar ku rope chain podanum, half touch 18, fineness 92",
            [("date", "delivery", "eppo", "epo", "naal")],
            said=("fineness", "touch_value", "touch_type", "model_name"),
            draft={"customer": ids["Senthil Kumar"], "weight": 19.46, "expected_delivery": None},
            items=[{"model_name": "Rope Chain", "length": "", "seal": "", "remarks": ""}],
        ),
        Case(
            "order without gold",
            f"Lakshmi R ku Lakshmi Ring size 12, delivery {written}",
            [("fineness", "touch", "weight")],
            said=("expected_delivery", "model_name", "length", "length_unit"),
            draft={"customer": ids["Lakshmi R"], "weight": 0, "fineness": 0, "phone_order": False},
            items=[{"model_name": "Lakshmi Ring", "length": "12", "length_unit": "SIZE"}],
        ),
    ]
