"""Error responses in the shape the frontend already reads: {"error": ...}."""

import logging

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

logger = logging.getLogger(__name__)


def _http_error(_: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse({"error": exc.detail}, exc.status_code, headers=exc.headers)


def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
    """400 with a list of issues, like the Zod errors. Never echoes the submitted values."""
    issues = [
        {"path": [part for part in error["loc"] if part != "body"], "message": error["msg"]}
        for error in exc.errors()
    ]
    return JSONResponse({"error": jsonable_encoder(issues)}, 400)


def _unexpected_error(_: Request, exc: Exception) -> JSONResponse:
    logger.error("Unhandled %s", type(exc).__name__)
    return JSONResponse({"error": "Server error"}, 500)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(HTTPException, _http_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(Exception, _unexpected_error)
