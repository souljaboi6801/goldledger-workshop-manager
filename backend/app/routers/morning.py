"""The Morning Shop Workflow on screen: see today's report, then approve the reminders."""

from datetime import timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai import agent, budget, morning
from app.ai.shop import today
from app.db import get_db
from app.models import ActivityLog
from app.security import CurrentUser, require_user
from app.services.rate_limit import check_limit

router = APIRouter(prefix="/morning", tags=["morning"])

Db = Annotated[Session, Depends(get_db)]
User = Annotated[CurrentUser, Depends(require_user)]

RUNS_PER_DAY = 5


class Decision(BaseModel):
    """The reminders to send, by customer id, with any text the owner changed."""

    send: list[str] = Field(default_factory=list, max_length=morning.MAX_REMINDERS)
    texts: dict[str, str] = Field(default_factory=dict, max_length=morning.MAX_REMINDERS)


def _thread(user: CurrentUser) -> str:
    return morning.thread_id(today(), user.session_id if user.is_demo else None)


@router.get("")
def report(db: Db, user: User) -> dict[str, Any]:
    with morning.saved_runs() as saved:
        return morning.status_of(morning.build(db, (), saved), _thread(user))


@router.post("/run")
def run(db: Db, user: User) -> dict[str, Any]:
    """Make today's report now, if the morning job has not made it yet."""
    check_limit(db, "morning-run", user.session_id, limit=RUNS_PER_DAY, window=timedelta(days=1))
    return start_run(db, _thread(user), demo=user.is_demo, who=user.session_id)


@router.post("/decide")
def decide(body: Decision, db: Db, user: User) -> dict[str, Any]:
    thread = _thread(user)
    with morning.saved_runs() as saved:
        workflow = morning.build(db, (), saved)
        if morning.status_of(workflow, thread)["status"] != "waiting":
            raise HTTPException(409, "There is no morning report waiting for approval.")
        result = morning.decide(workflow, thread, body.send, body.texts)
    sent = result.get("sent", [])
    log(
        db,
        "morning_approved",
        thread,
        f"Morning reminders approved: {len(sent)} of {len(result.get('reminders', []))}",
        {"results": [item["result"] for item in sent], "demo": user.is_demo},
    )
    return result


def start_run(db: Session, thread: str, *, demo: bool, who: str) -> dict[str, Any]:
    budget.check_budget(db)
    with budget.tracking() as usage, morning.saved_runs() as saved:
        result = morning.start(morning.build(db, agent.chat_models(), saved), thread, today(),
                               demo=demo)  # fmt: skip
    db.rollback()  # the three steps only read
    budget.charge(db, usage)
    log(
        db,
        "morning_run",
        thread,
        f"Morning report made: {len(result.get('reminders', []))} reminders to approve",
        {
            "demo": demo,
            "by": who,
            "cost_usd": round(usage.cost_usd, 6),
            "unusual_losses": len(result.get("losses", [])),
        },  # fmt: skip
    )
    return result


def log(db: Session, action: str, thread: str, description: str, meta: dict) -> None:
    db.add(
        ActivityLog(
            action=action,
            entity_type="morning_workflow",
            entity_id=thread,
            description=description,
            metadata_=meta,
        )
    )
    db.commit()
