from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.db import get_db
from app.schemas.auth import MeResponse, OtpErrorResponse, SuccessResponse, VerifyOtpRequest
from app.security import CurrentUser, require_token, require_user
from app.services.otp import create_otp, verify_otp
from app.services.otp_email import OtpEmailError, send_otp_email

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/request-otp")
def request_login_code(
    user: Annotated[CurrentUser, Depends(require_token)],
    db: Annotated[Session, Depends(get_db)],
) -> SuccessResponse:
    """Email a login code to the admin. Needs the token from the password step."""
    otp = create_otp(db, user.email)
    try:
        send_otp_email(user.email, otp)
    except OtpEmailError as exc:
        raise HTTPException(500, str(exc)) from exc
    return SuccessResponse()


@router.post(
    "/verify-otp",
    response_model=SuccessResponse,
    responses={400: {"model": OtpErrorResponse}},
)
def verify_login_code(
    body: VerifyOtpRequest,
    user: Annotated[CurrentUser, Depends(require_token)],
    db: Annotated[Session, Depends(get_db)],
):
    """Check the code. After this, the same token works on every protected endpoint."""
    result = verify_otp(db, user, body.otp)
    if result.ok:
        return SuccessResponse()
    error = OtpErrorResponse(
        error=result.error,
        attemptsRemaining=result.attempts_remaining,
        lockout=result.lockout,
    )
    return JSONResponse(error.model_dump(exclude_none=True), 400)


@router.get("/me")
def me(user: Annotated[CurrentUser, Depends(require_user)]) -> MeResponse:
    """The logged-in user. Only answers once 2FA is done."""
    return MeResponse(email=user.email)
