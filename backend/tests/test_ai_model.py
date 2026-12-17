"""One retry, then the other provider, then a friendly message. No real model is called."""

import pytest
from langchain_core.messages import AIMessage, HumanMessage

from app.ai import shop
from app.ai.assistant import instructions, make_tools
from app.ai.model import BUSY_MESSAGE, AssistantBusy, ask


class FakeModel:
    def __init__(self, *results):
        self.results = list(results)
        self.calls = 0

    def invoke(self, messages):
        self.calls += 1
        result = self.results.pop(0)
        if isinstance(result, Exception):
            raise result
        return AIMessage(result)


QUESTION = [HumanMessage("Hello")]


def run(*models):
    pauses = []
    return ask(models, QUESTION, pause=pauses.append), pauses


def test_the_first_model_answers():
    first, second = FakeModel("one"), FakeModel("two")
    answer, pauses = run(first, second)
    assert (answer.text, first.calls, second.calls, pauses) == ("one", 1, 0, [])


def test_one_failure_is_tried_again():
    first, second = FakeModel(TimeoutError("504"), "one"), FakeModel("two")
    answer, pauses = run(first, second)
    assert (answer.text, first.calls, second.calls, pauses) == ("one", 2, 0, [1])


def test_two_failures_change_the_provider():
    first, second = FakeModel(RuntimeError("503"), RuntimeError("503")), FakeModel("two")
    answer, _ = run(first, second)
    assert (answer.text, first.calls, second.calls) == ("two", 2, 1)


def test_a_used_up_daily_limit_changes_the_provider_at_once():
    first, second = FakeModel(RuntimeError("429 GenerateRequestsPerDay")), FakeModel("two")
    answer, pauses = run(first, second)
    assert (answer.text, first.calls, pauses) == ("two", 1, [])


def test_nobody_answers():
    first = FakeModel(RuntimeError("secret detail"), RuntimeError("secret detail"))
    with pytest.raises(AssistantBusy) as error:
        run(first, FakeModel(RuntimeError("503")))
    assert str(error.value) == BUSY_MESSAGE


def test_instructions_give_todays_date_and_the_timezone():
    assert str(shop.today()) in instructions()
    assert "Asia/Kolkata" in instructions()


def test_tool_schemas_stay_short():
    for tool in make_tools(None, lambda: ""):
        text = str(tool.args_schema)
        assert not any(word in text for word in ("$ref", "anyOf", "title"))
