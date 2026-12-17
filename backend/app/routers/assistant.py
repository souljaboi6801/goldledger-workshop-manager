"""The Shop Assistant chat. It answers and fills the order form; it never saves or sends."""

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai import agent, budget, voice
from app.ai.model import BUSY_MESSAGE, AssistantBusy
from app.config import get_settings
from app.db import get_db
from app.models import ActivityLog, Model
from app.security import CurrentUser, require_user
from app.services.rate_limit import check_limit

router = APIRouter(prefix="/assistant", tags=["assistant"])

Db = Annotated[Session, Depends(get_db)]
User = Annotated[CurrentUser, Depends(require_user)]

HOUR = timedelta(hours=1)
CHATS_PER_HOUR = 60
DEMO_CHATS_PER_HOUR = 20
NOT_SET_UP = "The assistant is not set up."
VOICE_PER_HOUR = 30
DEMO_VOICE_PER_HOUR = 10
NOT_HEARD = "The voice note could not be turned into text. Please try again or type it."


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
    budget.check_budget(db)
    with budget.tracking() as usage:
        try:
            reply = agent.run_agent(db, body.messages, models)
        except AssistantBusy:
            db.rollback()
            budget.charge(db, usage)
            _log(db, user, tools=[], draft=False, usage=usage, busy=True)
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, BUSY_MESSAGE) from None
    db.rollback()  # the tools only read; nothing they touched may be saved
    budget.charge(db, usage)
    _log(db, user, tools=[s.tool for s in reply.sources], draft=bool(reply.draft), usage=usage)
    return reply


def _log(
    db: Session,
    user: CurrentUser,
    *,
    tools: list[str],
    draft: bool,
    usage: budget.Usage,
    busy: bool = False,
    action: str = "ai_chat",
) -> None:
    """What the assistant did, never what was written: a chat can hold anything."""
    used = ", ".join(dict.fromkeys(tools)) or "no tools"
    db.add(
        ActivityLog(
            action=action,
            entity_type="assistant",
            entity_id=user.session_id,
            description="Shop Assistant was busy" if busy else f"Shop Assistant used {used}",
            metadata_={
                "tools": tools,
                "draft": draft,
                "busy": busy,
                "demo": user.is_demo,
                "tokens": usage.input_tokens + usage.output_tokens,
                "cost_usd": round(usage.cost_usd, 6),
            },
        )
    )
    db.commit()


class Transcript(BaseModel):
    text: str


@router.post("/transcribe", response_model=Transcript)
async def transcribe(audio: UploadFile, db: Db, user: User) -> Transcript:
    """A voice note to text. The owner edits the text; nothing runs until they send it."""
    data = await audio.read(voice.MAX_BYTES + 1)
    if not data or len(data) > voice.MAX_BYTES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The voice note is empty or too long.")
    mime_type = audio.content_type or "audio/webm"
    if not mime_type.startswith(("audio/", "video/webm")):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Send an audio file.")
    limit = DEMO_VOICE_PER_HOUR if user.is_demo else VOICE_PER_HOUR
    check_limit(db, "ai-voice", user.session_id, limit=limit, window=HOUR)
    budget.check_budget(db)
    names = list(db.scalars(select(Model.name).order_by(Model.name)))
    db.rollback()
    with budget.tracking() as usage:
        try:
            text = voice.transcribe(data, mime_type, names)
        except voice.TranscriptionFailed:
            text = None
    budget.charge(db, usage)
    _log(db, user, tools=["transcribe"], draft=False, usage=usage, busy=text is None,
         action="ai_voice")  # fmt: skip
    if text is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, NOT_HEARD)
    return Transcript(text=text)
