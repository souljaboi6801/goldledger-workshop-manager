from app.schemas.common import JsDatetime, ResponseModel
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
