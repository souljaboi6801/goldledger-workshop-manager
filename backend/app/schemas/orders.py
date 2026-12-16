from typing import Annotated, Literal

from pydantic import BeforeValidator, Field, StringConstraints

from app.schemas.common import ClientDate, JsDatetime, RequestModel, ResponseModel
from app.schemas.customers import CustomerOut
from app.schemas.masters import EmployeeOut, ModelOut


class OrderOut(ResponseModel):
    """Every column of an order row."""

    id: str
    token_no: int
    bill_no: str
    rec_date: JsDatetime
    contact_no: str
    customer_id: str
    model_id: str | None
    employee_id: str | None
    weight: float
    fineness: float
    full_touch: float
    half_touch: float
    touch_mode: str | None
    touch_value: float | None
    touch_type: str | None
    custom_purity: float | None
    length: str | None
    length_unit: str
    clip: str | None
    phone_order: bool
    seal: str | None
    final_weight: float
    balance: float
    wastage: float
    making_charges: float
    expected_delivery: JsDatetime | None
    finished_weight: float | None
    total_weight: float | None
    given_weight: float | None
    order_balance: float
    original_balance: float | None
    status: str
    processing_confirmed: bool
    processing_confirmed_at: JsDatetime | None
    gold_returned_immediately: bool
    is_rework: bool
    remarks: str | None
    weight_remarks: str | None
    created_at: JsDatetime
    updated_at: JsDatetime


class OrderWithMasters(OrderOut):
    model: ModelOut | None
    employee: EmployeeOut | None


class NameOnly(ResponseModel):
    name: str


class OrderCustomer(ResponseModel):
    name: str
    phone: str | None
    city: str | None
    customer_code: str | None
    total_due: float


class OrderPayment(ResponseModel):
    amount_paid: float
    balance_due: float
    paid_at: JsDatetime
    notes: str | None


class OrderForBill(OrderOut):
    """An order with what the bill view needs, including its linked payments."""

    customer: OrderCustomer
    model: NameOnly | None
    employee: NameOnly | None
    due_payments: list[OrderPayment]


class CustomerDetail(CustomerOut):
    orders: list[OrderWithMasters]


class OrderFull(OrderWithMasters):
    customer: CustomerOut


class DuePaymentOut(OrderPayment):
    id: str
    customer_id: str
    related_order_id: str | None
    previous_due: float


class BillItem(OrderFull):
    due_payments: list[DuePaymentOut]


class BillItems(ResponseModel):
    items: list[BillItem]


class IdAndName(ResponseModel):
    id: str
    name: str


class HistoryCustomer(OrderCustomer):
    id: str


class HistoryOrder(OrderForBill):
    customer: HistoryCustomer
    model: IdAndName | None
    employee: IdAndName | None


class DeletedOrder(OrderOut):
    """What the activity log keeps of a deleted order."""

    model: ModelOut | None


# --- Requests ---

TouchType = Literal["half", "full", "purity"]
LengthUnit = Literal["INCH", "PIDI", "SIZE", "Plastic Size", "Steel Size"]
BillNo = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
# The screens send "" when nothing is picked in a dropdown.
OptionalId = Annotated[str | None, BeforeValidator(lambda value: value or None)]
Amount = Annotated[float, Field(ge=0)]
TokenNo = Annotated[int, Field(gt=0, le=2_147_483_647)]


class OrderItem(RequestModel):
    """One item of a new bill."""

    model_id: OptionalId = None
    weight: Amount = 0
    fineness: Amount = 0
    half_touch: Amount = 0
    full_touch: Amount = 0
    touch_value: Amount = 0
    touch_type: TouchType = "half"
    custom_purity: float | None = None
    length: str = ""
    length_unit: LengthUnit = "INCH"
    clip: str = ""
    seal: str = ""
    final_weight: Amount = 0
    wastage: Amount = 0
    making_charges: Amount = 0
    phone_order: bool = False
    remarks: str = ""
    expected_delivery: ClientDate = None


class BillCreate(RequestModel):
    customer_id: str = Field(min_length=1)
    token_no: TokenNo
    bill_no: BillNo
    # "" for a customer without a phone.
    contact_no: str = ""
    rec_date: ClientDate = None
    # For items without their own date.
    expected_delivery: ClientDate = None
    weight_remarks: str | None = None
    items: list[OrderItem] = Field(min_length=1)


class OrderUpdate(RequestModel):
    """The Receiving form.

    Status, completion weights and balances are ignored here: they change only through the
    endpoints that keep the due correct.
    """

    contact_no: str = None
    customer_id: str = Field(default=None, min_length=1)
    model_id: OptionalId = None
    weight: Amount = None
    fineness: Amount = None
    full_touch: Amount = None
    half_touch: Amount = None
    touch_mode: str | None = None
    touch_value: Amount | None = None
    touch_type: TouchType | None = None
    custom_purity: float | None = None
    length: str | None = None
    length_unit: LengthUnit = None
    clip: str = None
    phone_order: bool = None
    seal: str = None
    final_weight: Amount = None
    balance: Amount = None
    wastage: Amount = None
    making_charges: Amount = None
    expected_delivery: ClientDate = None
    remarks: str = None


class OrderEdit(RequestModel):
    """The Edit Orders screen. Never changes the customer's due; the screen says so."""

    bill_no: BillNo = None
    contact_no: str = None
    model_id: OptionalId = None
    employee_id: OptionalId = None
    weight: Amount = None
    fineness: Amount = None
    touch_type: TouchType = None
    touch_value: Amount = None
    custom_purity: Amount | None = None
    length: str | None = None
    length_unit: LengthUnit = None
    final_weight: Amount = None
    finished_weight: Amount = None
    wastage: Amount = None
    total_weight: float = None
    order_balance: float = None
    processing_confirmed: bool = None
    is_rework: bool = None
    expected_delivery: ClientDate = None
    gold_returned_immediately: bool = None
    remarks: str | None = None
    weight_remarks: str | None = None


class Assign(RequestModel):
    employee_id: str = Field(min_length=1)


class Ids(RequestModel):
    ids: list[str] = Field(min_length=1)


class BatchIds(RequestModel):
    order_ids: list[str] = Field(min_length=1)


class Complete(RequestModel):
    finished_weight: Amount
    wastage: Amount
    is_rework: bool = False
    gold_returned_immediately: bool = False


class CompleteBatch(Complete, BatchIds):
    pass


class Deliver(RequestModel):
    given_weight: Amount = None


class AddWeight(RequestModel):
    amount: float = Field(gt=0)
    note: str = ""


# --- Results ---

# "none": no message was attempted. Phase 6 adds the sending.
WhatsAppResult = Literal["sent", "failed", "skipped", "none"]


class NextToken(ResponseModel):
    next_token: int


class BillCheck(ResponseModel):
    exists: bool
    customer_name: str | None


class BillCreated(ResponseModel):
    success: bool = True
    count: int
    orders: list[OrderOut]
    whatsapp: WhatsAppResult = "none"


class OrderEdited(ResponseModel):
    data: OrderOut
    whatsapp: WhatsAppResult = "none"


class CountResult(ResponseModel):
    success: bool = True
    count: int


class OrderCompleted(ResponseModel):
    data: OrderOut
    new_total_due: float | None


class BatchCompleted(ResponseModel):
    success: bool = True
    count: int
    is_last_batch: bool
    deferred: bool
    completed_count: int
    total_count: int
    new_total_due: float | None
    bill_balance: float | None


class BatchDelivered(ResponseModel):
    delivered: int
    is_final: bool
    whatsapp: WhatsAppResult = "none"
    customer_name: str


class WeightAddedOut(ResponseModel):
    previous_weight: float
    new_weight: float
    due_changed: bool
    old_due: float | None
    new_due: float | None
    whatsapp: WhatsAppResult = "none"
    customer_name: str | None


class OrderDeleted(ResponseModel):
    message: str = "Deleted"
    customer_due_before: float
    customer_due_after: float
