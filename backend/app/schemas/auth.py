from pydantic import BaseModel, Field


class VerifyOtpRequest(BaseModel):
    otp: str = Field(min_length=1, max_length=20)


class SuccessResponse(BaseModel):
    success: bool = True


class OtpErrorResponse(BaseModel):
    error: str
    attemptsRemaining: int | None = None
    lockout: bool | None = None


class MeResponse(BaseModel):
    email: str


class DemoStarted(BaseModel):
    token: str
    seconds: int
