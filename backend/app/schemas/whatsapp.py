from pydantic import Field

from app.schemas.common import RequestModel, ResponseModel
from app.services.whatsapp import MAX_LENGTH


class AlertRequest(RequestModel):
    """One customer, or bulk: everyone who owes the shop. preview: only show the text."""

    customer_id: str = None
    bulk: bool = False
    preview: bool = False
    custom_message: str = Field(default="", max_length=MAX_LENGTH)


class AlertPreview(ResponseModel):
    message: str


class AlertSent(ResponseModel):
    success: bool = True


class AlertSkipped(ResponseModel):
    skipped: bool = True
    customer_name: str


class BulkPreview(ResponseModel):
    """count: how many will get it. skipped: no phone. blocked: number not allowed."""

    count: int
    preview: str
    skipped: list[str]
    blocked: int


class BulkResult(ResponseModel):
    sent: int
    failed: int
    total: int
    skipped: list[str]
    blocked: int
