"""Talking to the language model: one retry, then the other provider, then a friendly message."""

import logging
import re
import time
from collections.abc import Callable, Sequence

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.runnables import Runnable

from app.ai import budget

log = logging.getLogger(__name__)

BUSY_MESSAGE = "The assistant is busy right now. Please try again in a minute."
# Free Gemini answers in 1 second or in 20. Waiting longer than this helps nobody.
TIMEOUT_SECONDS = 12
_DAILY_LIMIT = re.compile(r"per ?day|\bRPD\b|\bTPD\b", re.I)


class AssistantBusy(Exception):
    """No provider answered. Show BUSY_MESSAGE, never the error itself."""

    def __init__(self) -> None:
        super().__init__(BUSY_MESSAGE)


def connect(model: str, api_key: str, timeout: float = TIMEOUT_SECONDS) -> BaseChatModel:
    """ "google:gemini-..." or "groq:openai/...". The libraries do not retry: ask() does."""
    provider, name = model.split(":", 1)
    if provider == "google":
        from langchain_google_genai import ChatGoogleGenerativeAI

        # 1 means one request. 0 would mean Google's default of 5 retries.
        return ChatGoogleGenerativeAI(
            model=name, google_api_key=api_key, max_retries=1, timeout=timeout
        )
    if provider == "groq":
        from langchain_groq import ChatGroq

        return ChatGroq(model=name, api_key=api_key, max_retries=0, timeout=timeout)
    raise ValueError(f"Unknown LLM provider: {provider}")


def is_daily_limit(error: Exception) -> bool:
    return bool(_DAILY_LIMIT.search(str(error)))


def ask(
    models: Sequence[Runnable],
    messages: list[BaseMessage],
    pause: Callable[[float], None] = time.sleep,
) -> AIMessage:
    """The first model gets two tries, each other one gets one.

    Asking again is safe: a model only answers or names a tool, it changes nothing itself.
    """
    for number, model in enumerate(models):
        for last_try in (False, True) if number == 0 else (True,):
            try:
                reply = model.invoke(messages)
                budget.record(reply)
                return reply
            except Exception as error:
                # Only the type: the text can hold parts of the conversation.
                log.warning("Model %d failed: %s", number + 1, type(error).__name__)
                if last_try or is_daily_limit(error):
                    break
                pause(1)
    raise AssistantBusy
