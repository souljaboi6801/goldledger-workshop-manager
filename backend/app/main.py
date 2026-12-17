from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.ai.tracing import setup_tracing
from app.config import get_settings
from app.errors import register_error_handlers
from app.routers import (
    assistant,
    auth,
    customers,
    due,
    employees,
    expense_types,
    expenses,
    gold_rate,
    health,
    jobs,
    models,
    morning,
    orders,
    rates,
    reports,
    whatsapp,
)
from app.security import require_user

app = FastAPI(title="Gold Due API", version="0.1.0")
setup_tracing(get_settings())

app.add_middleware(
    CORSMiddleware,
    allow_origins=[get_settings().frontend_url.rstrip("/")],
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)
register_error_handlers(app)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Customer data must not stay in a browser or proxy cache."""
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(jobs.router)  # checks its own secret

# Everything else needs a login that has passed 2FA. tests/test_auth.py fails if any
# endpoint is left open.
for module in (
    customers,
    models,
    employees,
    rates,
    expense_types,
    expenses,
    orders,
    due,
    reports,
    gold_rate,
    whatsapp,
    assistant,
    morning,
):
    app.include_router(module.router, dependencies=[Depends(require_user)])
