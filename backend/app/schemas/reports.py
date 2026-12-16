from pydantic import Field

from app.schemas.common import JsDatetime, ResponseModel
from app.schemas.customers import CustomerOut
from app.schemas.masters import EmployeeOut
from app.schemas.orders import (
    DuePaymentOut,
    NameOnly,
    OrderFull,
    OrderOut,
    OrderPayment,
)


class ReportOrder(OrderFull):
    due_payments: list[OrderPayment]


class IdCount(ResponseModel):
    id: int


class ChargesSum(ResponseModel):
    making_charges: float


class _Totals(ResponseModel):
    """Counts and sums under the names Prisma gave them."""

    count: IdCount = Field(alias="_count")
    sum: ChargesSum = Field(alias="_sum")


class CustomerTotals(_Totals):
    customer_id: str
    customer: CustomerOut


class EmployeeTotals(_Totals):
    employee_id: str | None
    employee: EmployeeOut | None


class MonthTotals(ResponseModel):
    month: str
    revenue: float
    expense: float
    due: float


class DueCustomer(ResponseModel):
    name: str
    phone: str | None
    city: str | None
    customer_code: str | None


class DueOrder(OrderOut):
    customer: DueCustomer
    model: NameOnly | None
    employee: NameOnly | None
    due_payments: list[DuePaymentOut]


class DueRow(ResponseModel):
    id: str
    token_no: int
    bill_no: str
    customer_name: str
    customer_code: str | None
    original_due: float
    total_paid: float
    current_balance: float
    last_payment_date: JsDatetime | None
    order: DueOrder


class OrderWithBalance(ResponseModel):
    id: str
    token_no: int
    bill_no: str
    order_balance: float
    created_at: JsDatetime
    status: str
    model: NameOnly | None


class PaymentLine(OrderPayment):
    id: str


class CustomerDueDetail(CustomerOut):
    orders: list[OrderWithBalance]
    due_payments: list[PaymentLine]


class DueSummary(ResponseModel):
    total_outstanding: float
    customers_with_due: int
    oldest_due: JsDatetime | None
    collected_this_month: float


class DueDetail(ResponseModel):
    data: list[CustomerDueDetail]
    summary: DueSummary


class PaymentCustomer(ResponseModel):
    name: str
    customer_code: str | None


class PaymentToken(ResponseModel):
    token_no: int


class PaymentRecord(DuePaymentOut):
    customer: PaymentCustomer
    related_order: PaymentToken | None


class MonthDue(ResponseModel):
    month: str
    customers_owe: float
    shop_owes: float


class DueTrend(ResponseModel):
    data: list[MonthDue]
    total_customers_owe: float
    total_shop_owes: float
