from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.db import get_db
from app.schemas.auth import (
    DemoStarted,
    MeResponse,
    OtpErrorResponse,
    SuccessResponse,
    VerifyOtpRequest,
)
from app.security import CurrentUser, require_token, require_user
from app.services import demo
from app.services.otp import create_otp, verify_otp
from app.services.otp_email import OtpEmailError, send_otp_email
from app.services.rate_limit import check_limit, client_ip

router = APIRouter(prefix="/auth", tags=["auth"])

HOUR, DAY = timedelta(hours=1), timedelta(days=1)


@router.post("/demo", status_code=201)
def start_demo(request: Request, db: Annotated[Session, Depends(get_db)]) -> DemoStarted:
    """ "Try the live demo": open to everybody, so it is limited per address and in total."""
    if not demo.demo_is_on(db):
        raise HTTPException(404, "The demo is switched off")
    check_limit(db, "demo-start", client_ip(request), limit=10, window=HOUR)
    check_limit(db, "demo-start-all", "everybody", limit=500, window=DAY)
    token, _ = demo.start_session(db)
    return DemoStarted(token=token, seconds=int(demo.SESSION_TTL.total_seconds()))


@router.post("/request-otp")
def request_login_code(
    user: Annotated[CurrentUser, Depends(require_token)],
    db: Annotated[Session, Depends(get_db)],
) -> SuccessResponse:
    """Email a login code to the admin. Needs the token from the password step."""
    check_limit(db, "otp-request", user.user_id, limit=6, window=timedelta(minutes=15))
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
    check_limit(db, "otp-verify", user.user_id, limit=15, window=timedelta(minutes=15))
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
