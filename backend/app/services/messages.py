"""The WhatsApp texts (Tanglish), ported from lib/whatsapp.ts and lib/send-due-update.ts.

Only text is made here: no sending, no saving. Dates are Indian dates.
"""

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal

from app.config import get_settings
from app.models import Order
from app.services.bills import DONE, primary_row
from app.services.due import SETTLED, live_due
from app.services.weight_calc import Number, format_measured_weight, to_decimal

LINE = "─" * 21
MAX_BILLS = 10
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"]
INDIA = timedelta(hours=5, minutes=30)


@dataclass
class BillDue:
    bill_no: str
    token_no: int
    models: list[str] = field(default_factory=list)
    due: Decimal = Decimal(0)

    @property
    def is_open(self) -> bool:
        return abs(self.due) >= SETTLED

    @property
    def model_names(self) -> str:
        return ", ".join(self.models) or "—"


def bills_of(orders: list[Order]) -> list[BillDue]:
    """Finished orders grouped by bill, in the given order."""
    bills: dict[tuple[str, int], BillDue] = {}
    for order in orders:
        key = (order.bill_no, order.token_no)
        bill = bills.setdefault(key, BillDue(*key))
        if order.model:
            bill.models.append(order.model.name)
        bill.due += live_due(order)
    return list(bills.values())


def due_alert(name: str, total_due: float, orders: list[Order]) -> str:
    """Reminder with the newest open bills."""
    shop = get_settings().shop_name
    open_bills = [bill for bill in bills_of(orders) if bill.is_open]
    lines = "\n".join(
        f"Bill {bill.bill_no} (Token #{bill.token_no}): {bill.model_names} → Due: {_due(bill.due)}"
        for bill in open_bills[:MAX_BILLS]
    )
    total = f"*{_grams(abs(total_due))}g*" + (" (கடை கடன்)" if total_due <= 0 else "")
    return f"""வணக்கம் {name} அவர்களே,

{shop} இலிருந்து உங்கள் நிலுவை நினைவூட்டல்:

*உங்கள் Due விவரங்கள்:*
{lines}
{LINE}
Total Due: {total}

தயவுசெய்து கடைக்கு வந்து உங்கள் Due-ஐ தீர்க்கவும். நன்றி!
{shop}"""


def due_update(
    name: str,
    total_due: float,
    orders: list[Order],
    *,
    changed_bill: tuple[str, int],
    grams: float,
    returned_by_shop: bool = False,
) -> str:
    """Confirms gold that came in, or that the shop handed back, for one bill."""
    shop = get_settings().shop_name
    bills = bills_of(orders)
    this = next(bill for bill in bills if (bill.bill_no, bill.token_no) == changed_bill)
    others = [bill for bill in bills if bill is not this and bill.is_open]
    total = to_decimal(total_due)

    # v1 wrote "Pay" also when the shop handed gold back.
    what = "கடை இன்று Return பண்ணியது" if returned_by_shop else "இன்று Pay பண்ணியது"
    head = f"""வணக்கம் {name} அவர்களே,

{shop} - உங்கள் Due அறிவிப்பு:

{what}: {_grams(grams)}g
Order: Bill {this.bill_no} (Token #{this.token_no}) — {this.model_names}"""

    rest = ""
    if others:
        rest = "\n\nமற்ற Dues:\n" + "\n".join(
            f"- Bill {bill.bill_no} — {bill.model_names}: {_due(bill.due)}"
            for bill in others[:MAX_BILLS]
        )
    rest += f"\n\nTotal Due: {_due(total)}"

    if this.is_open and this.due < 0:
        result = f"\nகடையில் உங்களுக்கு மீதமுள்ளது: {_due(this.due)}{rest}"
    elif this.is_open:
        result = f"\nமீதமுள்ள Due: {_due(this.due)}{rest}"
    elif others or abs(total) >= SETTLED:
        # The total can also hold a due that belongs to no bill.
        result = f"\n\n✅ இந்த Order-ன் Due Clear ஆகிவிட்டது!{rest}"
    else:
        result = "\n\n🎉 இந்த Order மற்றும் உங்கள் மொத்த Due முழுவதும் Clear ஆகிவிட்டது! நன்றி."
    return f"{head}{result}\n\n{shop}"


def receiving(name: str, rows: list[Order], *, corrected: bool = False) -> str:
    """Confirms a new bill. Its items share one gold batch, so that is written once."""
    shop = get_settings().shop_name
    first = rows[0]
    touch = {"full": "Full Touch", "purity": f"Purity: {_plain(first.custom_purity)}%"}.get(
        first.touch_type, "Half Touch"
    )
    items = "\n\n".join(
        f"""*{number}. {_model(row, "—")}*
நீளம்: {row.length or ""} {row.length_unit}
கொக்கி: {row.clip or "-"}
சீல்: {row.seal or "-"}
Final Weight (estimate): {_grams(row.final_weight)}g
சேதம் (estimate): {_grams(row.wastage)}g
கூலி: ₹{_plain(row.making_charges)}"""
        for number, row in enumerate(rows, start=1)
    )
    days = {(row.expected_delivery + INDIA).date() for row in rows if row.expected_delivery}
    expected = ""
    if days:
        note = " (earliest item)" if len(days) > 1 else ""
        expected = f"Expected Delivery: {_day(min(days))}{note}\n"
    head = "*(திருத்தப்பட்ட விவரங்கள் — Corrected Order Details)*\n\n" if corrected else ""
    return f"""{head}வணக்கம் {name} அவர்களே,
{shop} உங்கள் Order பெறப்பட்டது!

Bill No: {first.bill_no} | Token: #{first.token_no}
பெயர்: {name}

Fineness: {_plain(first.fineness)}
Touch: {_plain(first.touch_value)} ({touch}) → வரவு எடை: {format_measured_weight(first.weight)}g

*Items:*

{items}
{LINE}
{expected}உங்கள் Order தயாரிக்கப்பட்டவுடன் தெரிவிப்போம். நன்றி!
{shop}"""


def delivery(name: str, rows: list[Order], batch: list[Order]) -> str:
    """One message for the items handed over now: the whole bill, or a part of it."""
    shop = get_settings().shop_name
    primary = primary_row(rows)
    whole_bill = all(row.status == "delivered" for row in rows)
    given = to_decimal(primary.weight)
    used = _total(row for row in rows if row.status in DONE)
    items = "\n\n".join(
        f"""*Item: {_model(row)}*
Length: {row.length or ""} {row.length_unit}
கொக்கி: {row.clip or "-"}
சீல்: {row.seal or "-"}
Final Weight (estimate): {_grams(row.final_weight)}g"""
        for row in batch
    )
    news = "Order முழுவதும் Delivery ஆனது!" if whole_bill else "Order Delivery தகவல்:"
    head = f"""வணக்கம் {name} அவர்களே,
{shop} இலிருந்து உங்கள் {news}

Bill No: {primary.bill_no}
Token: #{primary.token_no}

*Delivered Items:*

{items}
{LINE}
"""
    if whole_bill:
        return f"""{head}வரவு எடை (மொத்தம்): {format_measured_weight(given)}g
மொத்த தீர்மானம் எடை + சேதம்: {_grams(used)}g

{_final_due(live_due(primary))}

உங்கள் அனைத்து நகைகளும் இன்று வழங்கப்பட்டது. நன்றி!
{shop}"""

    finished = sum((to_decimal(row.finished_weight) for row in batch), Decimal(0))
    waiting = "\n".join(
        f"- {_model(row)} - Expected: "
        + (_day(row.expected_delivery + INDIA) if row.expected_delivery else "—")
        for row in rows
        if row.status not in DONE
    )
    if waiting:
        waiting = f"\n\n*இன்னும் தயாராக வேண்டிய Items:*\n{waiting}"
    return f"""{head}தீர்மானம் எடை (Combined): {_grams(finished)}g
சேதம் (Combined): {_grams(_total(batch) - finished)}g
மொத்தம்: {_grams(_total(batch))}g
{LINE}
வரவு எடை (மொத்தம்): {format_measured_weight(given)}g
இதுவரை பயன்படுத்தியது: {_grams(used)}g
மீதமுள்ள தங்கம்: {_grams(given - used)}g{waiting}

நன்றி, {shop}"""


def _final_due(due: Decimal) -> str:
    """What is owed now: without gold that was paid or handed back before the delivery."""
    if abs(due) < SETTLED:
        return "நிலுவை இல்லை - முழுமையாக தீர்க்கப்பட்டது ✓"
    if due > 0:
        return f"நீங்கள் கடைக்கு செலுத்த வேண்டிய தங்கம்: {_grams(due)}g"
    return f"கடையில் உங்களுக்கு மீதமுள்ளது: {_grams(-due)}g"


def _total(rows) -> Decimal:
    """Finished weight plus wastage."""
    return sum(
        (to_decimal(row.finished_weight) + to_decimal(row.wastage) for row in rows), Decimal(0)
    )


def _model(row: Order, missing: str = "Item") -> str:
    return row.model.name if row.model else missing


def _grams(value: Number | None) -> str:
    return f"{to_decimal(value):.3f}"


def _due(due: Decimal) -> str:
    return f"{_grams(abs(due))}g" + (" (கடை கடன்)" if due <= -SETTLED else "")


def _plain(value: Number | None) -> str:
    """91.6 stays 91.6 and 92.0 becomes 92."""
    return f"{to_decimal(value).normalize():f}"


def _day(day: datetime) -> str:
    return f"{day.day:02d} {MONTHS[day.month - 1]} {day.year}"
