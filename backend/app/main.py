from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.errors import register_error_handlers
from app.routers import auth, health

app = FastAPI(title="Gold Due API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[get_settings().frontend_url.rstrip("/")],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
register_error_handlers(app)

# Routers added from Phase 3 on must be included with dependencies=[Depends(require_user)].
# tests/test_auth.py fails if any endpoint is left open.
app.include_router(health.router)
app.include_router(auth.router)
