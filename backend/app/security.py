"""Who is calling, and have they passed 2FA?

Supabase issues a token as soon as the password is right, so a valid token alone is not
enough. Every token carries the id of its login session; /auth/verify-otp records that id,
and protected endpoints check it.
"""

import logging
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import TwoFactorSession

logger = logging.getLogger(__name__)
_bearer = HTTPBearer(auto_error=False)

# Public-key algorithms only. Accepting HS256 here would let a forger sign with the public key.
_ALGORITHMS = ["ES256", "RS256"]
_CLOCK_SKEW_SECONDS = 30


@dataclass(frozen=True)
class CurrentUser:
    user_id: str
    email: str
    session_id: str


@lru_cache
def get_jwks_client() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(get_settings().supabase_jwks_url, timeout=10)


def _unauthorized() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED, "Unauthorized", headers={"WWW-Authenticate": "Bearer"}
    )


def require_token(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> CurrentUser:
    """A valid Supabase token. Only for the 2FA endpoints; use require_user elsewhere."""
    if credentials is None:
        raise _unauthorized()
    token = credentials.credentials
    try:
        claims = jwt.decode(
            token,
            get_jwks_client().get_signing_key_from_jwt(token).key,
            algorithms=_ALGORITHMS,
            audience="authenticated",
            issuer=get_settings().jwt_issuer,
            leeway=_CLOCK_SKEW_SECONDS,
            options={"require": ["exp", "iat", "aud", "iss", "sub", "session_id"]},
        )
    except jwt.PyJWKClientConnectionError as exc:
        logger.error("Could not load the Supabase signing keys")
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Login service unavailable"
        ) from exc
    except jwt.PyJWTError as exc:
        raise _unauthorized() from exc

    email = (claims.get("email") or "").strip().lower()
    if not email or not claims["session_id"]:
        raise _unauthorized()
    return CurrentUser(user_id=claims["sub"], email=email, session_id=claims["session_id"])


def require_user(
    user: Annotated[CurrentUser, Depends(require_token)],
    db: Annotated[Session, Depends(get_db)],
) -> CurrentUser:
    """A valid token whose login session has passed 2FA. Every protected endpoint uses this."""
    verified = db.get(TwoFactorSession, user.session_id)
    if verified is None or verified.user_id != user.user_id:
        # 403 always means "2FA missing": the frontend sends the user back to login.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Two-factor verification required")
    return user
