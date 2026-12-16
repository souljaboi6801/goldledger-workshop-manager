"""Shared schema pieces: camelCase JSON and JavaScript-style dates, as the screens expect."""

from datetime import UTC, datetime
from typing import Annotated, Any

from pydantic import BaseModel, BeforeValidator, ConfigDict, PlainSerializer
from pydantic.alias_generators import to_camel


def to_js_iso(value: datetime) -> str:
    """2026-12-16T05:39:16.865Z, like Date.toISOString(). The database stores naive UTC."""
    return f"{value.isoformat(timespec='milliseconds')}Z"


def parse_client_date(value: Any) -> Any:
    """ISO date or date-time → naive UTC. Blank counts as not given. No timezone means UTC."""
    if not isinstance(value, str):
        return value
    if not value.strip():
        return None
    parsed = datetime.fromisoformat(value.strip())
    return parsed.astimezone(UTC).replace(tzinfo=None) if parsed.tzinfo else parsed


JsDatetime = Annotated[datetime, PlainSerializer(to_js_iso, return_type=str)]
ClientDate = Annotated[datetime | None, BeforeValidator(parse_client_date)]


class ResponseModel(BaseModel):
    """Read from a database row, written as camelCase JSON."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class RequestModel(BaseModel):
    """Request body. Like the Zod schemas: unknown keys are ignored, "5" is not a number.

    An optional field is written `str = None`: it may be left out, but not sent as null.
    """

    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, strict=True, allow_inf_nan=False
    )

    def changes(self) -> dict[str, Any]:
        """Only the fields the client sent."""
        return self.model_dump(exclude_unset=True)


class DataResponse[T](BaseModel):
    data: T


class MessageResponse(BaseModel):
    message: str
