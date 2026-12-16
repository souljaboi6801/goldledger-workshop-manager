from pydantic import Field

from app.schemas.common import RequestModel, ResponseModel
from app.schemas.customers import CustomerOut
from app.schemas.orders import DuePaymentOut
from app.services.whatsapp import WhatsAppResult


class PaymentCreate(RequestModel):
    customer_id: str = Field(min_length=1)
    related_order_id: str = Field(min_length=1)
    amount_paid: float = Field(gt=0)
    notes: str = ""
    # What the screen showed when the amount was typed. The bill itself decides.
    gold_returned: bool = None


class PaymentSaved(ResponseModel):
    data: DuePaymentOut
    new_total_due: float
    whatsapp: WhatsAppResult = "none"
    customer_name: str


class CustomerPayment(DuePaymentOut):
    customer: CustomerOut
