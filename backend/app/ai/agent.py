"""The Shop Assistant: one model with all the tools, in a plain loop.

The model only chooses tools and writes text. Every number comes from a tool, an order draft
only fills the form, and nothing here saves or sends anything.
"""

import json
from collections.abc import Callable, Sequence
from functools import lru_cache
from typing import Any, Literal

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_core.runnables import Runnable
from langsmith import traceable
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.ai.assistant import instructions, make_tools
from app.ai.draft import OrderDraft
from app.ai.model import ask, connect
from app.config import get_settings

MAX_STEPS = 6
STEPS_MESSAGE = "That needs too many steps. Please ask one thing at a time."


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=2000)


class Source(BaseModel):
    """A tool the answer is built on, with what it was asked and what it gave."""

    tool: str
    input: dict[str, Any]
    output: Any


class Reply(BaseModel):
    text: str
    # Only for a new order: the values for the form. The owner checks them and clicks Save.
    draft: OrderDraft | None = None
    sources: list[Source] = []


Ask = Callable[[Sequence[Runnable], list[BaseMessage]], AIMessage]


@traceable(name="shop_assistant", run_type="chain")
def run_agent(
    db: Session, turns: list[Turn], models: Sequence[BaseChatModel], asker: Ask = ask
) -> Reply:
    """Answer the last user turn. Raises AssistantBusy if no model answers."""
    drafts: list[OrderDraft] = []
    # Only the user's own words count for an order: never the assistant's earlier replies.
    said = "\n".join(turn.text for turn in turns if turn.role == "user")
    tools = {tool.name: tool for tool in make_tools(db, lambda: said, drafts.append)}
    bound = [model.bind_tools(list(tools.values())) for model in models]
    messages: list[BaseMessage] = [SystemMessage(instructions())]
    messages += [
        HumanMessage(turn.text) if turn.role == "user" else AIMessage(turn.text) for turn in turns
    ]
    sources: list[Source] = []
    for _ in range(MAX_STEPS):
        reply = asker(bound, messages)
        messages.append(reply)
        if not reply.tool_calls:
            return Reply(
                text=reply.text.strip(), draft=drafts[-1] if drafts else None, sources=sources
            )
        for call in reply.tool_calls:
            tool = tools.get(call["name"])
            try:
                if tool is None:
                    raise ValueError(f"There is no tool called {call['name']}")
                result = tool.invoke(call["args"])
            except Exception as error:  # the model sees its mistake and can try again
                result = f"Error: {error}"[:500]
            sources.append(Source(tool=call["name"], input=call["args"], output=_parse(result)))
            messages.append(ToolMessage(result, tool_call_id=call["id"]))
    return Reply(text=STEPS_MESSAGE, draft=drafts[-1] if drafts else None, sources=sources)


@lru_cache
def chat_models() -> tuple[BaseChatModel, ...]:
    """The main model, then the fallback. Empty when no key is set."""
    settings = get_settings()
    keys = {"google": settings.google_api_key, "groq": settings.groq_api_key}
    chosen = [
        (settings.llm_provider, settings.llm_model),
        (settings.llm_fallback_provider, settings.llm_fallback_model),
    ]
    return tuple(
        connect(f"{provider}:{name}", keys[provider].get_secret_value())
        for provider, name in chosen
        if provider and name and keys.get(provider)
    )


def _parse(result: str) -> Any:
    try:
        return json.loads(result)
    except ValueError:
        return result
