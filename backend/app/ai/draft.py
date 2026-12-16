"""A new order from a chat message, checked and ready for the form. Nothing is saved here.

The model only passes on what the customer said. This code finds the jewellery model, works out
the weight and says what is still missing, so the model can ask instead of guessing.
"""

from datetime import date
from difflib import get_close_matches

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.shop import CustomerFound, customer_found, grams, today
from app.models import Customer, Model
from app.schemas.orders import LengthUnit, TouchType
from app.services.weight_calc import calc_weight

# What people say, and what is stamped on the piece.
_SEALS = {"24k": "999", "22k": "916", "18k": "750"}


class _Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class DraftItemInput(_Input):
    model_name: str | None = Field(None, description="Jewellery model, such as Chain or Ring")
    length: str | None = Field(None, description='As said, such as "12.5+12.5". Never add it up')
    length_unit: LengthUnit = "INCH"
    clip: str | None = None
    seal: str | None = Field(None, description='Stamp or karat, such as "916" or "22K"')
    final_weight: float | None = Field(None, gt=0, description="Wanted weight in grams, if said")
    remarks: str | None = None


class OrderDraftInput(_Input):
    customer_id: str | None = Field(None, description="From search_customer. Never invent one")
    phone_order: bool = Field(
        False, description="Only true if the order came by phone and no gold was given yet"
    )
    weight: float | None = Field(
        None, gt=0, description="Gold received in grams, only if said. Else worked out from touch"
    )
    fineness: float | None = Field(None, gt=0, le=100)
    touch_value: float | None = Field(None, gt=0)
    touch_type: TouchType = "half"
    custom_purity: float | None = Field(None, gt=0, le=100)
    expected_delivery: date | None = None
    weight_remarks: str | None = None
    items: list[DraftItemInput] = Field(min_length=1, max_length=20)


class DraftItem(BaseModel):
    model_id: str | None
    model_name: str | None
    length: str
    length_unit: LengthUnit
    clip: str
    seal: str
    final_weight: float
    remarks: str


class OrderDraft(BaseModel):
    """The values for the form. The owner adds the bill number and clicks Save."""

    customer: CustomerFound | None
    phone_order: bool
    weight: float
    # The same weight for reading aloud or showing in the chat.
    weight_grams: str
    fineness: float
    touch_value: float
    touch_type: TouchType
    custom_purity: float
    expected_delivery: date | None
    weight_remarks: str
    items: list[DraftItem]
    # Ask about these before the draft is used.
    missing: list[str]
    problems: list[str]


def create_order_draft(db: Session, draft: OrderDraftInput) -> OrderDraft:
    missing, problems = [], []
    customer = db.get(Customer, draft.customer_id) if draft.customer_id else None
    if draft.customer_id and customer is None:
        problems.append("This customer does not exist. Use search_customer.")
    if customer is None:
        missing.append("customer")

    weight = 0.0
    if not draft.phone_order:
        if draft.touch_type == "purity" and draft.touch_value and not draft.custom_purity:
            missing.append("custom purity")
        worked_out = calc_weight(
            draft.touch_value, draft.fineness, draft.touch_type, draft.custom_purity
        )
        # A weight that was said counts, as in the form, where the owner can type over it.
        weight = draft.weight or float(worked_out)
        if draft.weight and worked_out and abs(draft.weight - float(worked_out)) >= 0.01:
            problems.append(
                f"The weight given is {grams(draft.weight)} g, but touch and fineness"
                f" give {grams(worked_out)} g. Ask which one is right."
            )
        if not draft.fineness:
            missing.append("fineness")
        if not weight and not draft.touch_value:
            missing.append("gold weight or touch")
    if draft.expected_delivery is None:
        missing.append("delivery date")
    elif draft.expected_delivery < today():
        problems.append("The delivery date is in the past.")

    models = list(db.scalars(select(Model).order_by(Model.name, Model.id)))
    items = []
    for number, item in enumerate(draft.items, start=1):
        which = f" of item {number}" if len(draft.items) > 1 else ""
        found, note = _find_model(models, item.model_name)
        if found is None:
            missing.append(f"model{which}")
        if note:
            problems.append(note)
        items.append(
            DraftItem(
                model_id=found.id if found else None,
                model_name=found.name if found else None,
                length=(item.length or "").strip(),
                length_unit=item.length_unit,
                clip=(item.clip or "").strip(),
                seal=_seal(item.seal),
                final_weight=item.final_weight or 0,
                remarks=(item.remarks or "").strip(),
            )
        )
    return OrderDraft(
        customer=customer_found(customer) if customer else None,
        phone_order=draft.phone_order,
        weight=weight,
        weight_grams=grams(weight),
        # A phone order has no measurements yet: the form switches these fields off.
        fineness=0 if draft.phone_order else draft.fineness or 0,
        touch_value=0 if draft.phone_order else draft.touch_value or 0,
        touch_type=draft.touch_type,
        custom_purity=0 if draft.phone_order else draft.custom_purity or 0,
        expected_delivery=draft.expected_delivery,
        weight_remarks=(draft.weight_remarks or "").strip(),
        items=items,
        missing=missing,
        problems=problems,
    )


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


def _seal(text: str | None) -> str:
    said = (text or "").strip()
    key = said.lower().replace(" ", "").replace("karat", "k").replace("carat", "k")
    return _SEALS.get(key.removesuffix("t") if key.endswith("kt") else key, said)
