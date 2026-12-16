from typing import Annotated, Any

from pydantic import BeforeValidator, Field

from app.schemas.common import JsDatetime, RequestModel, ResponseModel
from app.schemas.orders import OrderWithMasters


def _blank_to_none(value: Any) -> Any:
    """Phone is unique, so "no phone" must be null: two empty strings would collide."""
    if isinstance(value, str):
        return value.strip() or None
    return value


class CustomerCreate(RequestModel):
    name: str = Field(min_length=1)
    phone: Annotated[str | None, BeforeValidator(_blank_to_none)] = None
    city: str = None
    address: str = None


class CustomerUpdate(RequestModel):
    name: str = Field(default=None, min_length=1)
    phone: Annotated[
        Annotated[str, Field(min_length=10)] | None, BeforeValidator(_blank_to_none)
    ] = None
    city: str = None
    id_proof_type: str = None
    id_proof_number: str = None
    address: str = None


class CustomerOut(ResponseModel):
    id: str
    customer_code: str | None
    name: str
    phone: str | None
    city: str | None
    id_proof_type: str | None
    id_proof_number: str | None
    address: str | None
    total_due: float
    # The frontend's spelling, with a capital A in "App".
    last_whatsapp_alert_at: JsDatetime | None = Field(alias="lastWhatsAppAlertAt")
    created_at: JsDatetime
    updated_at: JsDatetime


class CustomerDetail(CustomerOut):
    orders: list[OrderWithMasters]


class CustomerPage(ResponseModel):
    data: list[CustomerOut]
    total: int
    page: int
    page_size: int
