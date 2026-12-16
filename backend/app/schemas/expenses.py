from pydantic import Field

from app.schemas.common import ClientDate, JsDatetime, RequestModel, ResponseModel


class ExpenseTypeCreate(RequestModel):
    name: str = Field(min_length=1)


class ExpenseTypeOut(ResponseModel):
    id: str
    name: str
    created_at: JsDatetime


class ExpenseCreate(RequestModel):
    category: str = Field(min_length=1)
    amount: float = Field(gt=0)
    note: str = None
    date: ClientDate = None
    created_by: str = None


class ExpenseUpdate(RequestModel):
    category: str = Field(default=None, min_length=1)
    amount: float = Field(default=None, gt=0)
    note: str | None = None
    date: ClientDate = None


class ExpenseOut(ResponseModel):
    id: str
    category: str
    amount: float
    note: str | None
    date: JsDatetime
    created_by: str | None
    created_at: JsDatetime
    updated_at: JsDatetime
