"""LangSmith tracing for the Shop Assistant, voice and the Morning Shop Workflow.

LangChain and LangGraph read their settings from the environment, while this app reads .env
through pydantic-settings. So the values are copied into the environment once, at start-up.
Without LANGSMITH_TRACING=true and a key nothing is traced.
"""

import os

from app.config import Settings


def setup_tracing(settings: Settings) -> bool:
    key = settings.langsmith_api_key
    if not (settings.langsmith_tracing and key and key.get_secret_value()):
        os.environ["LANGSMITH_TRACING"] = "false"
        return False
    os.environ["LANGSMITH_TRACING"] = "true"
    os.environ["LANGSMITH_API_KEY"] = key.get_secret_value()
    os.environ["LANGSMITH_PROJECT"] = settings.langsmith_project
    # Production traces only a share of the runs: cost and privacy (decision 50).
    os.environ["LANGSMITH_TRACING_SAMPLING_RATE"] = str(settings.langsmith_sampling_rate)
    return True
