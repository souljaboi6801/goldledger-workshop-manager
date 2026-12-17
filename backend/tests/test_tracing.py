import os

from pydantic import SecretStr

from app.ai.tracing import setup_tracing
from app.config import Settings


def test_tracing_is_off_without_a_key(monkeypatch):
    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    settings = Settings(langsmith_tracing=True, langsmith_api_key=None)
    assert setup_tracing(settings) is False
    assert os.environ["LANGSMITH_TRACING"] == "false"


def test_tracing_copies_the_settings_into_the_environment(monkeypatch):
    for name in ("LANGSMITH_TRACING", "LANGSMITH_API_KEY", "LANGSMITH_PROJECT",
                 "LANGSMITH_TRACING_SAMPLING_RATE"):  # fmt: skip
        monkeypatch.delenv(name, raising=False)
    settings = Settings(
        langsmith_tracing=True,
        langsmith_api_key=SecretStr("key"),
        langsmith_project="shop",
        langsmith_sampling_rate=0.25,
    )
    assert setup_tracing(settings) is True
    assert os.environ["LANGSMITH_PROJECT"] == "shop"
    assert os.environ["LANGSMITH_TRACING_SAMPLING_RATE"] == "0.25"
    # Leave tracing off for the other tests.
    monkeypatch.setenv("LANGSMITH_TRACING", "false")
