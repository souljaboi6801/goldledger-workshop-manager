"""A new order from a chat message, checked and ready for the form. Nothing is saved here.

The model only passes on what the customer said, in the customer's words. This code checks
every value against those words and removes what was not said, finds the customer and the
jewellery model, works out the delivery date and the weight, and says what is still missing,
so the model can ask instead of guessing.
"""

import calendar
import re
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from difflib import get_close_matches
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.shop import (
    CustomerFound,
    customer_found,
    grams,
    plain_name,
    search_customer,
    today,
)
from app.models import Customer, Model
from app.schemas.orders import LengthUnit, TouchType
from app.services.weight_calc import calc_weight

Weekday = Literal["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
WEEKDAYS: tuple[Weekday, ...] = Weekday.__args__

# The words that count as saying a value. Tanglish as people type it, and Tamil.
_DAYS_FROM_TODAY = {
    0: ("today", "innaikku", "innaiku", "inniki", "inniku", "indru", "இன்று"),
    1: ("tomorrow", "nalaiku", "nalaikku", "naalaiku", "naalaikku", "nalai", "naalai", "நாளை"),
    2: ("day after", "naalanniki", "nalanniki", "nalanniku", "nalaniku", "மறுநாள்"),
    7: ("week", "vaaram", "varam", "வாரம்"),
}
_WEEKDAY_WORDS = {
    "monday": ("monday", "thingal", "somavaram"),
    "tuesday": ("tuesday", "sevvai", "chevvai"),
    "wednesday": ("wednesday", "budhan", "bhudhan", "puthan"),
    "thursday": ("thursday", "viyazhan", "vyazhan", "viyalan"),
    "friday": ("friday", "velli", "vellikizhamai"),
    "saturday": ("saturday", "sani", "sanikizhamai"),
    "sunday": ("sunday", "nyayiru", "gnayiru", "nayiru"),
}
_TOUCH_WORDS = {
    "half": ("half", "arai", "அரை"),
    "full": ("full", "muzhu", "mulu", "முழு"),
    "purity": ("purity",),
}
_UNIT_WORDS = {
    "INCH": ("inch", "inches", '"'),
    "PIDI": ("pidi",),
    "SIZE": ("size",),
    "Plastic Size": ("plastic",),
    "Steel Size": ("steel",),
}
_PHONE_WORDS = ("phone", "call", "போன்")
# A number counts for a field only when said with that field's label or unit: in "half touch 20,
# fineness 92" the 20 is the touch and never the weight. Common misspellings count as the label.
_FINENESS = r"fineness|finenes|fitness|finess|finness"
_TOUCH = r"touch"
_PURITY = r"purity"
_WEIGHT = r"(?<!final )(?<!finished )weight|(?<!theermanam )edai"
_FINAL_WEIGHT = r"final weight|finished weight|final|theermanam edai"
_GRAMS = r"g|gm|gms|gram|grams|kiram"
# The user agreeing to add a new customer, after the assistant asked.
_NEW_CUSTOMER_WORDS = (
    "yes",
    "yeah",
    "ok",
    "okay",
    "create",
    "new",
    "add",
    "aama",
    "ama",
    "sari",
    "seri",
    "puthu",
    "pudhu",
    "ஆமா",
    "சரி",
    "புது",
)
READY = (
    "Complete: the weight is worked out. Say so in one sentence: the owner checks the form,"
    " adds the bill number and saves. Ask nothing."
)
# What people say, and what is stamped on the piece.
_SEALS = {"24": "999", "22": "916", "18": "750"}
_KARAT = r"\s*(?:k|kt|karat|carat|ct)\b"


class _Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class DraftItemInput(_Input):
    model_name: str | None = Field(None, description="Jewellery model, as said")
    length: str | None = Field(
        None,
        description="Length or size number as said: 'size 14' gives 14, '12.5+12.5 inch' gives"
        " 12.5+12.5. Never add it up, never in remarks",
    )
    length_unit: LengthUnit | None = Field(None, description="Only if said: 'size 14' gives SIZE")
    clip: str | None = None
    seal: str | None = Field(None, description="Stamp or karat, e.g. 916 or 22K")
    final_weight: float | None = Field(
        None, gt=0, description="Wanted weight: the number said with 'final weight' or 'gram'"
    )
    remarks: str | None = Field(None, description="Only the user's own extra words")


class OrderDraftInput(_Input):
    customer: str | None = Field(None, description="Customer name or number, as said")
    new_customer: bool = Field(
        False,
        description="True only after the user agreed to add this name as a new customer."
        " The owner adds them in the form",
    )
    phone_order: bool = Field(False, description="Only if said: ordered by phone, no gold yet")
    weight: float | None = Field(
        None, gt=0, description="Gold received: the number said with 'g', 'gram' or 'weight'"
    )
    fineness: float | None = Field(
        None, gt=0, le=100, description="The number said with 'fineness', e.g. 91.6"
    )
    touch_value: float | None = Field(None, gt=0, description="The number said with 'touch'")
    touch_type: TouchType | None = Field(None, description="Only if said: half, full or purity")
    custom_purity: float | None = Field(
        None,
        gt=0,
        le=100,
        description="Only with touch_type purity: the number said with 'purity', e.g. 'purity"
        " 99' gives 99. Never the touch or the fineness",
    )
    delivery_in_days: int | None = Field(
        None, ge=0, le=366, description="Delivery said as days from today: tomorrow is 1"
    )
    delivery_day: int | None = Field(None, ge=1, le=31, description="Delivery said as a date")
    delivery_month: int | None = Field(None, ge=1, le=12, description="With delivery_day. No year")
    delivery_weekday: Weekday | None = Field(None, description="Delivery said as a weekday")
    weight_remarks: str | None = None
    items: list[DraftItemInput] = Field(min_length=1, max_length=20)


class DraftItem(BaseModel):
    model_id: str | None
    model_name: str | None
    length: str
    length_unit: LengthUnit | None
    clip: str
    seal: str
    final_weight: float
    remarks: str


class OrderDraft(BaseModel):
    """The values for the form. The owner adds the bill number and clicks Save."""

    customer: CustomerFound | None
    # A name the owner agreed to add: the form opens its new customer box with it.
    new_customer: str | None
    phone_order: bool
    weight: float
    # The same weight for reading aloud or showing in the chat.
    weight_grams: str
    fineness: float
    touch_value: float
    touch_type: TouchType | None
    custom_purity: float
    expected_delivery: date | None
    weight_remarks: str
    items: list[DraftItem]
    # Ask about these before the draft is used.
    missing: list[str]
    problems: list[str]
    # Given by the model but never said by the user, so taken out. They are in `missing` too.
    not_said: list[str]
    # What the model should tell the owner now.
    next_step: str


class Heard:
    """What the user said. A value of the draft counts only if it is in here."""

    def __init__(self, text: str) -> None:
        self.text = " ".join(text.lower().split())
        self.words = set(_words(self.text))
        self.numbers = {_decimal(n) for n in re.findall(r"\d+(?:\.\d+)?", self.text)}
        self._compact = re.sub(r"\s+", "", self.text)
        # Spaces inside a length go, the one before the unit stays: "12.5 + 12.5 inch".
        self._compact_units = re.sub(r"\s*\+\s*", "+", self.text)

    def number(self, value: float | int) -> bool:
        return _decimal(str(value)) in self.numbers

    def words_of(self, value: str) -> bool:
        """Every word of the value was said, in any order: "Ramesh Babu", "S-Hook"."""
        wanted = _words(value)
        return bool(wanted) and all(word in self.words for word in wanted)

    def piece(self, value: str) -> bool:
        """Said as it is, spaces aside, with every number in it: "12.5+12.5"."""
        compact = re.sub(r"\s+", "", value.lower())
        numbers = re.findall(r"\d+(?:\.\d+)?", compact)
        return compact in self._compact and all(self.number(n) for n in numbers)

    def _with_label(self, labels: str, units: str = "") -> list[str]:
        """Numbers said right after a label ("fineness 92") or right before a unit ("12 g").

        Never before a label: in "touch 10 purity 99" the 10 belongs to the touch, not the purity.
        """
        found = re.findall(rf"\b(?:{labels})\s*[:=-]?\s*(\d+(?:\.\d+)?)(?!\d|\.\d)", self.text)
        if units:
            found += re.findall(rf"(?<![\d.])(\d+(?:\.\d+)?)\s*(?:{units})\b", self.text)
        return found

    def labelled(self, labels: str) -> float | None:
        """The last number said right after its label: "fineness 92", "purity: 99"."""
        found = self._with_label(labels)
        return float(found[-1]) if found else None

    def said_as(self, value: float | None, labels: str, units: str = "") -> bool:
        """This number was said for this field, not just somewhere in the message."""
        wanted = _decimal(str(value or 0))
        return any(_decimal(n) == wanted for n in self._with_label(labels, units))

    def unit_next_to(self, length: str) -> LengthUnit | None:
        """The unit said right next to the length: "18 inch", "size 14". Nothing is assumed."""
        number = re.escape(re.sub(r"\s+", "", length.lower()))
        for unit, words in _UNIT_WORDS.items():
            pattern = "|".join(re.escape(word) for word in words if word.isalpha())
            if re.search(rf"(?<![\d.]){number}\s*(?:{pattern})\b", self._compact_units) or (
                unit != "INCH" and re.search(rf"\b(?:{pattern})\s*{number}(?!\d|\.\d)", self.text)
            ):
                return unit
        return None

    def any(self, phrases: tuple[str, ...]) -> bool:
        return any(
            re.search(rf"(?<!\w){re.escape(p)}(?!\w)", self.text) if p.isascii() else p in self.text
            for p in phrases
        )


def create_order_draft(db: Session, draft: OrderDraftInput, said: str) -> OrderDraft:
    """`said`: everything the user wrote in this chat, to check each value against."""
    heard = Heard(said)
    missing, problems, not_said = [], [], []

    def keep(value, was_said: bool, label: str):
        if value is None or value == "" or was_said:
            return value
        not_said.append(label)
        return None

    def or_heard(value, found: float | None, label: str):
        """A number read from the user's own words, when the model left it out or got it wrong."""
        if value or not found:
            return value
        if label in not_said:
            not_said.remove(label)
        return found

    phone_order = bool(keep(draft.phone_order or None, heard.any(_PHONE_WORDS), "phone order"))
    said_name = plain_name(draft.customer or "")
    name = keep(said_name or None, _said_name(heard, said_name), "customer")
    customer, note = _find_customer(db, name) if name else (None, None)
    agreed = keep(draft.new_customer or None, heard.any(_NEW_CUSTOMER_WORDS), "new customer")
    new_customer = name if customer is None and name and agreed else None
    if note and not new_customer:
        problems.append(note)
    if customer is None and not new_customer:
        missing.append("customer")

    weight_said = keep(draft.weight, heard.said_as(draft.weight, _WEIGHT, _GRAMS), "gold weight")
    # A number said with its label counts even when the model left it out.
    fineness = keep(draft.fineness, heard.said_as(draft.fineness, _FINENESS), "fineness")
    fineness = or_heard(fineness, heard.labelled(_FINENESS), "fineness")
    touch = keep(draft.touch_value, heard.said_as(draft.touch_value, _TOUCH), "touch")
    touch = or_heard(touch, heard.labelled(_TOUCH), "touch")
    touch_type = keep(
        draft.touch_type, heard.any(_TOUCH_WORDS.get(draft.touch_type or "", ())), "touch type"
    )
    purity = keep(draft.custom_purity, heard.said_as(draft.custom_purity, _PURITY), "custom purity")
    if touch_type == "purity":
        purity = or_heard(purity, heard.labelled(_PURITY), "custom purity")
    weight = 0.0
    if phone_order:
        fineness = touch = purity = touch_type = None
    else:
        if touch and not touch_type:
            missing.append("touch type: half, full or purity")
        if touch_type == "purity" and touch and not purity:
            missing.append("custom purity")
        if purity and touch_type != "purity":
            problems.append("A custom purity was given, but not purity touch. Ask which is right.")
        worked_out = calc_weight(touch, fineness, touch_type, purity) if touch_type else 0
        # A weight that was said counts, as in the form, where the owner can type over it.
        weight = weight_said or float(worked_out)
        if weight_said and worked_out and abs(weight_said - float(worked_out)) >= 0.01:
            problems.append(
                f"The weight given is {grams(weight_said)} g, but touch and fineness"
                f" give {grams(worked_out)} g. Ask which one is right."
            )
        if not fineness:
            missing.append("fineness")
        if not weight and not touch:
            missing.append("gold weight or touch")

    delivery = _delivery(draft, heard, not_said, problems)
    if delivery is None:
        missing.append("delivery date")

    models = list(db.scalars(select(Model).order_by(Model.name, Model.id)))
    items = []
    for number, item in enumerate(draft.items, start=1):
        which = f" of item {number}" if len(draft.items) > 1 else ""
        model_words = _said_words(heard, item.model_name, models)
        if item.model_name and not model_words:
            not_said.append(f"model{which}")
        found, note = _find_model(models, model_words)
        if found is None:
            missing.append(f"model{which}")
        if note:
            problems.append(note)
        length = keep(_clean(item.length), heard.piece(item.length or ""), f"length{which}")
        # "24 inch" sent as the length: the number stays, the unit is read from what was said.
        length = re.sub(r"\s*(?:inch(?:es)?|size|pidi)$", "", length or "", flags=re.I) or None
        unit = keep(
            item.length_unit,
            heard.any(_UNIT_WORDS.get(item.length_unit or "", ())),
            f"length unit{which}",
        ) or (heard.unit_next_to(length) if length else None)
        if length and not unit:
            missing.append(f"length unit{which}: inch, size or pidi")
        seal = _seal(item.seal)
        final_weight = item.final_weight
        items.append(
            DraftItem(
                model_id=found.id if found else None,
                model_name=found.name if found else None,
                length=length or "",
                length_unit=unit,
                clip=keep(_clean(item.clip), heard.words_of(item.clip or ""), f"clip{which}") or "",
                seal=keep(seal, _said_seal(heard, seal), f"seal{which}") or "",
                final_weight=keep(
                    final_weight,
                    heard.said_as(final_weight, _FINAL_WEIGHT, _GRAMS),
                    f"wanted weight{which}",
                )
                or 0,
                remarks=keep(
                    _clean(item.remarks), heard.words_of(item.remarks or ""), f"remarks{which}"
                )
                or "",
            )
        )
    weight_remarks = keep(
        _clean(draft.weight_remarks), heard.words_of(draft.weight_remarks or ""), "weight remarks"
    )
    asks = list(
        dict.fromkeys(missing + [n for n in not_said if not any(m.startswith(n) for m in missing)])
    )
    return OrderDraft(
        customer=customer_found(customer) if customer else None,
        new_customer=new_customer,
        phone_order=phone_order,
        weight=weight,
        weight_grams=grams(weight),
        # A phone order has no measurements yet: the form switches these fields off.
        fineness=fineness or 0,
        touch_value=touch or 0,
        touch_type=touch_type,
        custom_purity=purity or 0,
        expected_delivery=delivery,
        weight_remarks=weight_remarks or "",
        items=items,
        missing=asks,
        problems=problems,
        not_said=not_said,
        next_step=(
            READY
            + (
                f' "{new_customer}" is a new customer: the form opens a box to add them.'
                if new_customer
                else ""
            )
        )
        if not asks and not problems
        else "Ask the owner only about missing and problems.",
    )


def _delivery(
    draft: OrderDraftInput, heard: Heard, not_said: list[str], problems: list[str]
) -> date | None:
    """The date from what was said. The year always comes from today in the shop."""
    now, dates, unsaid = today(), [], False
    days = draft.delivery_in_days
    if days is not None:
        if heard.any(_DAYS_FROM_TODAY.get(days, ())) or heard.number(days):
            dates.append(now + timedelta(days=days))
        else:
            unsaid = True
    if draft.delivery_day is not None:
        if heard.number(draft.delivery_day):
            month = draft.delivery_month
            month_said = month is not None and (
                heard.any((calendar.month_name[month].lower(), calendar.month_abbr[month].lower()))
                or heard.number(month)
            )
            found = _next_date(now, draft.delivery_day, month if month_said else None)
            if found is None:
                problems.append("That delivery date does not exist. Ask for it again.")
            else:
                dates.append(found)
        else:
            unsaid = True
    weekday = draft.delivery_weekday
    if weekday is not None:
        if heard.any(_WEEKDAY_WORDS[weekday]):
            ahead = (WEEKDAYS.index(weekday) - now.weekday() - 1) % 7 + 1
            dates.append(now + timedelta(days=ahead))
        else:
            unsaid = True
    if unsaid and not dates:
        not_said.append("delivery date")
    if len(set(dates)) > 1:
        options = " or ".join(f"{day:%d %B %Y}" for day in sorted(set(dates)))
        problems.append(f"The delivery date is not clear: {options}. Ask which one.")
        return None
    return dates[0] if dates else None


def _next_date(now: date, day: int, month: int | None) -> date | None:
    """The first such date from today on: this year or the next, this month or a later one."""
    if month is not None:
        for year in (now.year, now.year + 1):
            if day <= calendar.monthrange(year, month)[1] and date(year, month, day) >= now:
                return date(year, month, day)
        return None
    for ahead in range(13):
        year, month = divmod(now.month - 1 + ahead, 12)
        year, month = now.year + year, month + 1
        if day <= calendar.monthrange(year, month)[1] and date(year, month, day) >= now:
            return date(year, month, day)
    return None


def _find_customer(db: Session, name: str) -> tuple[Customer | None, str | None]:
    """Only a customer whose name or number is the one said. Otherwise the question to ask."""
    found = search_customer(db, name)
    wanted = name.lower()
    by_name = [c for c in found.customers if wanted in c.name.lower() or c.customer_code == name]
    exact = [c for c in by_name if c.name.lower() == wanted or c.customer_code == name]
    pick = exact if len(exact) == 1 else by_name if len(by_name) == 1 else []
    if pick and not found.similar_names_only:
        return db.get(Customer, pick[0].customer_id), None
    options = ", ".join(c.name for c in found.customers)
    if not found.customers:
        return None, f'No customer found for "{name}". Ask: create a new customer?'
    if found.similar_names_only:
        return None, f'No customer called "{name}". Ask: {options}, or a new customer?'
    return None, f'"{name}" is not clear. Ask which one: {options}.'


def _find_model(models: list[Model], name: str | None) -> tuple[Model | None, str | None]:
    """The model with this name, or the only one that contains it. Never a guess."""
    wanted = " ".join((name or "").lower().split())
    if not wanted:
        return None, None
    names = {" ".join(model.name.lower().split()): model for model in models}
    if wanted in names:
        return names[wanted], None
    partly = [model for key, model in names.items() if wanted in key]
    if len(partly) == 1:
        return partly[0], None
    close = partly or [names[key] for key in get_close_matches(wanted, names, 3, 0.6)]
    if not close:
        return None, f'There is no model called "{name}".'
    options = ", ".join(model.name for model in close[:5])
    return None, f'"{name}" is not clear. Ask which one: {options}.'


def _said_name(heard: Heard, name: str | None) -> bool:
    text = _clean(name)
    return bool(text) and (heard.words_of(text) or (text.isdigit() and heard.number(text)))


def _said_words(heard: Heard, text: str | None, models: list[Model]) -> str:
    """Only the words that were said and are in a model name.

    "Kada Bangle" for "oru bangle" leaves "bangle", "ku box chain" leaves "box chain".
    """
    said = [word for word in _words(text or "") if word in heard.words]
    known = {word for model in models for word in _words(model.name)}
    # A name the shop does not have stays, so the owner hears that there is no such model.
    return " ".join([word for word in said if word in known] or said)


def _seal(text: str | None) -> str:
    """916 from "916 seal", "22K", "22 karat" or "22kt". Anything else stays as written."""
    said = _clean(text)
    if stamp := re.search(r"\b(\d{3})\b", said):
        return stamp[1]
    if karat := re.search(rf"\b(\d{{2}}){_KARAT}", said, re.I):
        return _SEALS.get(karat[1], said)
    return said


def _said_seal(heard: Heard, seal: str) -> bool:
    if re.fullmatch(r"[\d.]+", seal) and not re.fullmatch(r"\d{3}", seal):
        return False  # a number such as 91.6 is a fineness, not a stamp
    karat = next((k for k, stamp in _SEALS.items() if stamp == seal), None)
    return (heard.number(seal) if seal.isdigit() else heard.words_of(seal)) or bool(
        karat and re.search(rf"(?<!\d){karat}{_KARAT}", heard.text)
    )


def _clean(text: str | None) -> str:
    return " ".join((text or "").split())


def _words(text: str) -> list[str]:
    return re.findall(r"\w+", text.lower())


def _decimal(text: str) -> Decimal:
    try:
        return Decimal(text)
    except InvalidOperation:
        return Decimal(-1)
