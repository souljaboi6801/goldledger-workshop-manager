"""The Shop Assistant chat. It answers and fills the order form; it never saves or sends."""

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.ai import agent
from app.ai.model import BUSY_MESSAGE, AssistantBusy
from app.config import get_settings
from app.db import get_db
from app.models import ActivityLog
from app.security import CurrentUser, require_user
from app.services.rate_limit import check_limit

router = APIRouter(prefix="/assistant", tags=["assistant"])

Db = Annotated[Session, Depends(get_db)]
User = Annotated[CurrentUser, Depends(require_user)]

HOUR = timedelta(hours=1)
CHATS_PER_HOUR = 60
DEMO_CHATS_PER_HOUR = 20
NOT_SET_UP = "The assistant is not set up."


class ChatRequest(BaseModel):
    messages: list[agent.Turn] = Field(min_length=1, max_length=20)

    @field_validator("messages")
    @classmethod
    def ends_with_the_user(cls, turns: list[agent.Turn]) -> list[agent.Turn]:
        if turns[-1].role != "user":
            raise ValueError("The last message must be the user's")
        return turns


@router.post("/chat", response_model=agent.Reply)
def chat(body: ChatRequest, db: Db, user: User) -> agent.Reply:
    models = agent.chat_models()
    if not models:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, NOT_SET_UP)
    limit = DEMO_CHATS_PER_HOUR if user.is_demo else CHATS_PER_HOUR
    check_limit(db, "ai-chat", user.session_id, limit=limit, window=HOUR)
    check_limit(db, "ai-chat-all", "everybody", limit=get_settings().ai_chats_per_day,
                window=timedelta(days=1))  # fmt: skip
    try:
        reply = agent.run_agent(db, body.messages, models)
    except AssistantBusy:
        db.rollback()
        _log(db, user, tools=[], draft=False, busy=True)
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, BUSY_MESSAGE) from None
    db.rollback()  # the tools only read; nothing they touched may be saved
    _log(db, user, tools=[source.tool for source in reply.sources], draft=bool(reply.draft))
    return reply


def _log(db: Session, user: CurrentUser, *, tools: list[str], draft: bool, busy=False) -> None:
    """What the assistant did, never what was written: a chat can hold anything."""
    used = ", ".join(dict.fromkeys(tools)) or "no tools"
    db.add(
        ActivityLog(
            action="ai_chat",
            entity_type="assistant",
            entity_id=user.session_id,
            description="Shop Assistant was busy" if busy else f"Shop Assistant used {used}",
            metadata_={"tools": tools, "draft": draft, "busy": busy, "demo": user.is_demo},
        )
    )
    db.commit()
