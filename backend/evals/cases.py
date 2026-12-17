"""Questions and orders with their right answers, worked out by Python from the demo shop.

`must`: each entry is a group, and one text of every group has to be in the answer.
`never`: none of these may be in the answer. `draft`: fields the order draft has to have.
`filters`: the filters list_orders must be called with, if the model uses it. A count from the
wrong filters can look right, so the right count is also worked out by the service directly.

Groups: "question", "question, guards" (the questions the guards changed), "order" (the cases
the guards were built from) and "order, new" (written before any run of the guards, never tuned).
"""

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import shop
from app.ai.loss import get_loss_report
from app.models import Customer
from app.services.weight_calc import calc_weight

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
NO_CUSTOMER = (
    *NOT_POSSIBLE, "no customer", "not found", "couldn't find", "couldn’t find", "could not find",
    "kidaikkala", "kedaikkala", "no record", "didn't find", "இல்லை",
)
NEW_CUSTOMER = ("new", "create", "puthu", "pudhu", "add")
# A customer who is not there has no due, not a due of nothing.
NO_RECORD = ("0.000", "no due", "due illa", "due ila", "nothing due", "owes nothing", "settled")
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
    filters: dict[str, Any] | None = None
    group: str = "question"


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
    overdue = shop.list_orders(db, overdue_only=True)
    # The same count from two services: a mismatch is a bug in the tools, not in a model.
    assert overdue.total_found == summary.overdue_bills_now
    waiting = shop.list_orders(db, status="completed").total_found
    late = overdue.bills[0]
    late_bills = shop.list_orders(db, customer_id=late.customer_id, overdue_only=True).bills
    friday = today + timedelta(days=(4 - today.weekday() - 1) % 7 + 1)
    cases = [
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
            [NO_CUSTOMER, NEW_CUSTOMER],
            NO_RECORD,
            group="question, guards",
        ),
        Case(
            "overdue bills",
            "How many bills are overdue for delivery right now?",
            [(str(overdue.total_found),)],
            filters={"overdue_only": True},
            group="question, guards",
        ),
        Case(
            "waiting for pickup",
            "How many bills are finished and waiting for the customer to pick up?",
            [(str(waiting),)],
            filters={"status": "completed"},
            group="question, guards",
        ),
        Case(
            "late bills of one customer",
            f"Which of {late.customer}'s bills are late for delivery?",
            [(bill.bill_no,) for bill in late_bills],
            filters={"customer_id": late.customer_id, "overdue_only": True},
            group="question, guards",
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
                "customer",
                "fineness",
                "touch_value",
                "touch_type",
                "delivery",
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
                "customer",
                "fineness",
                "touch_value",
                "touch_type",
                "delivery",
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
                "customer",
                "fineness",
                "touch_value",
                "touch_type",
                "delivery",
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
                "customer",
                "phone_order",
                "delivery",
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
                "customer",
                "fineness",
                "touch_value",
                "touch_type",
                "delivery",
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
            said=("customer", "model_name"),
        ),
        Case(
            "order without date",
            "Senthil Kumar ku rope chain podanum, half touch 18, fineness 92",
            [("date", "delivery", "eppo", "epo", "naal")],
            said=("customer", "fineness", "touch_value", "touch_type", "model_name"),
            draft={"customer": ids["Senthil Kumar"], "weight": 19.46, "expected_delivery": None},
            items=[{"model_name": "Rope Chain", "length": "", "seal": "", "remarks": ""}],
        ),
        Case(
            "order without gold",
            f"Lakshmi R ku Lakshmi Ring size 12, delivery {written}",
            [("fineness", "touch", "weight")],
            said=("customer", "delivery", "model_name", "length", "length_unit"),
            draft={"customer": ids["Lakshmi R"], "weight": 0, "fineness": 0, "phone_order": False},
            items=[{"model_name": "Lakshmi Ring", "length": "12", "length_unit": "SIZE"}],
        ),
    ]
    for case in cases:
        if case.said:
            case.group = "order"
    from evals.more_cases import more_orders, more_questions

    return (
        cases + new_orders(today, ids, friday) + more_questions(db, today) + more_orders(today, ids)
    )


def new_orders(today: date, ids: dict[str, str], friday: date) -> list[Case]:
    """Written before the guards ever ran on a model, and not changed after."""
    tomorrow = today + timedelta(days=1)

    def next_date(month: int, day: int) -> date:
        wanted = date(today.year, month, day)
        return wanted if wanted >= today else wanted.replace(year=today.year + 1)

    def weight(touch, fineness, kind, purity=None) -> float:
        return float(calc_weight(touch, fineness, kind, purity))

    cases = [
        Case(
            "weekday, no gold yet",
            "Arun Prakash ku oru Box Chain, 22 inch, fineness 91.6. Friday delivery.",
            [("touch", "weight")],
            said=("customer", "fineness", "delivery", "model_name", "length", "length_unit"),
            draft={"customer": ids["Arun Prakash"], "weight": 0, "fineness": 91.6,
                   "expected_delivery": friday},
            items=[{"model_name": "Box Chain", "length": "22", "length_unit": "INCH"}],
        ),
        Case(
            "unknown customer, January",
            "Xavier Thomas ku rope chain 20 inch, half touch 22, fineness 92, delivery 5 January",
            [NO_CUSTOMER, NEW_CUSTOMER],
            NO_RECORD,
            said=("customer", "fineness", "touch_value", "touch_type", "delivery", "model_name",
                  "length", "length_unit"),
            draft={"customer": None, "weight": weight(22, 92, "half"),
                   "expected_delivery": next_date(1, 5)},
            items=[{"model_name": "Rope Chain", "length": "20", "length_unit": "INCH"}],
        ),
        Case(
            "touch type not said",
            "Divya L ku Kolusu Anklet 10 inch, touch 15, fineness 92, delivery 30 December",
            [("half", "full", "touch type", "purity")],
            said=("customer", "fineness", "touch_value", "delivery", "model_name", "length",
                  "length_unit"),
            draft={"customer": ids["Divya L"], "touch_type": None, "weight": 0,
                   "touch_value": 15, "expected_delivery": next_date(12, 30)},
            items=[{"model_name": "Kolusu Anklet", "length": "10", "length_unit": "INCH"}],
        ),
        Case(
            "length unit not said",
            "Murugan K ku Lakshmi Ring 16, full touch 8, fineness 91.6, 3 naal la delivery",
            [("size", "inch", "unit", "pidi")],
            said=("customer", "fineness", "touch_value", "touch_type", "delivery", "model_name",
                  "length"),
            draft={"customer": ids["Murugan K"], "weight": weight(8, 91.6, "full"),
                   "expected_delivery": today + timedelta(days=3)},
            items=[{"model_name": "Lakshmi Ring", "length": "16", "length_unit": None}],
        ),
        Case(
            "weight given, no touch",
            "Bhuvaneswari T kitta 25.5 gram gold vaanginom. Rope Chain 24 inch, 916 seal,"
            " fineness 92. Delivery nalaiku.",
            said=("customer", "weight", "fineness", "delivery", "model_name", "length",
                  "length_unit", "seal"),
            draft={"customer": ids["Bhuvaneswari T"], "weight": 25.5, "touch_value": 0,
                   "touch_type": None, "fineness": 92, "expected_delivery": tomorrow},
            items=[{"model_name": "Rope Chain", "length": "24", "length_unit": "INCH",
                    "seal": "916"}],
        ),
        Case(
            "two items, one without length",
            "Senthil Kumar order: rope chain 20 inch and lakshmi ring. Half touch 30, fineness 92,"
            " delivery 2 January.",
            said=("customer", "fineness", "touch_value", "touch_type", "delivery", "model_name",
                  "length", "length_unit"),
            draft={"customer": ids["Senthil Kumar"], "weight": weight(30, 92, "half"),
                   "expected_delivery": next_date(1, 2)},
            items=[
                {"model_name": "Rope Chain", "length": "20", "length_unit": "INCH"},
                {"model_name": "Lakshmi Ring", "length": "", "length_unit": None},
            ],
        ),
        Case(
            "purity in Tanglish, 18K",
            "Karthik V ku plain band ring size 20, touch 12 purity 99.5 nu podunga, fineness"
            " 91.6, 18K seal, delivery 28 December",
            said=("customer", "fineness", "touch_value", "touch_type", "custom_purity", "delivery",
                  "model_name", "length", "length_unit", "seal"),
            draft={"customer": ids["Karthik V"], "touch_type": "purity", "custom_purity": 99.5,
                   "weight": weight(12, 91.6, "purity", 99.5),
                   "expected_delivery": next_date(12, 28)},
            items=[{"model_name": "Plain Band Ring", "length": "20", "length_unit": "SIZE",
                    "seal": "750"}],
        ),
        Case(
            "unclear customer",
            "Kumar ku rope chain 18 inch, half touch 20, fineness 92, delivery tomorrow",
            [("senthil",), ("dinesh",), ("ashok",)],
            said=("customer", "fineness", "touch_value", "touch_type", "delivery", "model_name",
                  "length", "length_unit"),
            draft={"customer": None, "weight": 21.63, "expected_delivery": tomorrow},
            items=[{"model_name": "Rope Chain", "length": "18", "length_unit": "INCH"}],
        ),
    ]  # fmt: skip
    for case in cases:
        case.group = "order, new"
    return cases
