from pydantic import Field

from app.schemas.common import ClientDate, JsDatetime, RequestModel, ResponseModel


class ModelCreate(RequestModel):
    name: str = Field(min_length=1)
    code: str = None
    karat: str = None
    making_charge_percent: float = Field(default=None, ge=0, le=100)
    weight_range: str = None


class ModelUpdate(RequestModel):
    name: str = Field(default=None, min_length=1)
    code: str = Field(default=None, min_length=1)
    karat: str = Field(default=None, min_length=1)
    making_charge_percent: float = Field(default=None, ge=0, le=100)
    weight_range: str = None


class ModelOut(ResponseModel):
    id: str
    code: str | None
    name: str
    karat: str | None
    making_charge_percent: float
    weight_range: str | None
    created_at: JsDatetime
    updated_at: JsDatetime


class EmployeeCreate(RequestModel):
    name: str = Field(min_length=1)
    role: str = Field(min_length=1)
    phone: str = None
    joined_at: ClientDate = None


class EmployeeUpdate(RequestModel):
    name: str = Field(default=None, min_length=1)
    role: str = Field(default=None, min_length=1)
    phone: str = None


class EmployeeOut(ResponseModel):
    id: str
    name: str
    role: str
    phone: str | None
    joined_at: JsDatetime
    created_at: JsDatetime
    updated_at: JsDatetime


class RateCreate(RequestModel):
    karat: str = Field(min_length=1)
    rate_per_gram: float = Field(gt=0)


class RatesBulkCreate(RequestModel):
    rates: dict[str, float]
    source: str = "manual"


class RatesBulkResponse(ResponseModel):
    success: bool = True
    count: int


class RateOut(ResponseModel):
    id: str
    karat: str
    rate_per_gram: float
    updated_at: JsDatetime
    created_at: JsDatetime
