"""Gemini against Groq: the same questions, tools and instructions for each model.

    uv run --group evals python -m evals.compare_llms [model ...]

Runs on a throwaway Postgres with the demo shop, never on a real database. Only free use: the
keys have no billing, and a used-up daily limit stops that model. Finished cases are kept in
evals/results/, so a second run goes on where the first one stopped.
"""

import json
import os
import re
import sys
import tempfile
import time
from pathlib import Path

import pixeltable_pgserver
from alembic import command
from alembic.config import Config
from dotenv import dotenv_values
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.ai import shop
from app.ai.assistant import instructions, make_tools
from app.ai.draft import OrderDraft
from app.ai.model import connect, is_daily_limit
from app.config import BACKEND_DIR, to_psycopg_url
from app.services import demo_data
from evals.cases import Case, build_cases

MODELS = [
    # gemini-3.8-flash is left out: 20 free requests a day, about 8 questions.
    "google:gemini-3.1-flash-lite",
    "google:gemini-3.5-flash-lite",
    "groq:openai/gpt-oss-120b",
    "groq:qwen/qwen3.8-27b",
]
RESULTS = Path(__file__).parent / "results"
MAX_STEPS = 8

DEADLINE = time.monotonic() + float(os.environ.get("EVAL_SECONDS", "100000"))


class DailyLimit(Exception):
    pass


class OutOfTime(Exception):
    pass


def ask_patiently(llm, messages: list, requests: list[dict]) -> AIMessage:
    """Like the live app, but it waits for free limits instead of changing the provider.

    Every request is written down: its seconds, and the seconds waited after a failure.
    """
    for _ in range(6):
        if time.monotonic() > DEADLINE:
            raise OutOfTime
        started = time.monotonic()
        try:
            reply = llm.invoke(messages)
            usage = reply.usage_metadata or {}
            requests.append(
                {
                    "seconds": round(time.monotonic() - started, 2),
                    "error": None,
                    "waited": 0,
                    "tokens_in": usage.get("input_tokens", 0),
                    "tokens_out": usage.get("output_tokens", 0),
                }
            )
            return reply
        except Exception as error:
            took, message = round(time.monotonic() - started, 2), str(error)
            if is_daily_limit(error):
                raise DailyLimit(message[:400]) from error
            status = re.search(r"\b(429|500|503|504)\b", message)
            kind = (
                "wrong tool name"
                if "tool_use_failed" in message
                else status[1]
                if status
                else "timeout"
                if re.search("time", type(error).__name__ + message[:200], re.I)
                else type(error).__name__
            )
            wait = 20 if kind == "429" else 2
            requests.append({"seconds": took, "error": kind, "waited": wait})
            if sum(r["error"] == kind for r in requests) > 3 and kind != "429":
                raise
            time.sleep(wait)
    raise RuntimeError("No answer after 6 tries")


def run_case(model, case: Case, db: Session) -> dict:
    drafts: list[OrderDraft] = []
    tools = {tool.name: tool for tool in make_tools(db, drafts.append)}
    llm = model.bind_tools(list(tools.values()))
    messages = [SystemMessage(instructions()), HumanMessage(case.text)]
    requests, calls, seen = [], [], [case.text, instructions()]
    answer, gave_up = "", None
    for _ in range(MAX_STEPS):
        try:
            reply = ask_patiently(llm, messages, requests)
        except (DailyLimit, OutOfTime):
            raise
        except Exception as error:
            gave_up = f"gave up: {requests[-1]['error'] or type(error).__name__}"
            break
        messages.append(reply)
        if not reply.tool_calls:
            answer = reply.text
            break
        for call in reply.tool_calls:
            calls.append({"name": call["name"], "args": call["args"]})
            try:
                result = tools[call["name"]].invoke(call["args"])
            except Exception as error:  # the model sees its mistake and can try again
                result = f"Error: {error}"[:500]
            seen.append(result)
            messages.append(ToolMessage(result, tool_call_id=call["id"]))
    problems = [gave_up] if gave_up else check(case, answer, drafts)
    invented = find_invented(case, calls, answer, seen)
    good = [r for r in requests if not r["error"]]
    return {
        "case": case.name,
        "ok": not problems,
        "problems": problems,
        "invented": invented,
        "question": case.text,
        "answer": answer,
        "tools": calls,
        "seconds_clean": round(sum(r["seconds"] for r in good), 1),
        "seconds_total": round(sum(r["seconds"] + r["waited"] for r in requests), 1),
        "requests": requests,
    }


# Values that mean "not said".
_EMPTY = {"touch_type": "half", "length_unit": "INCH", "phone_order": False}


def find_invented(case: Case, calls: list[dict], answer: str, seen: list[str]) -> list[str]:
    """Details that neither the user nor a tool gave. False sentences need a person to read."""
    found = []
    for call in calls:
        if call["name"] != "create_order_draft":
            continue
        fields = dict(call["args"])
        items = fields.pop("items", None) or []
        customer = fields.pop("customer_id", None)
        if customer and customer not in " ".join(seen):
            found.append(f"customer_id={customer!r}")
        for part in (fields, *items):
            for name, value in part.items():
                empty = value in (None, "", 0) or value == _EMPTY.get(name)
                if not empty and name not in case.said:
                    found.append(f"{name}={value!r}")
    known = {_number(n) for text in seen for n in _NUMBERS.findall(text)}
    for number in _NUMBERS.findall(answer):
        # Small whole numbers are counts, list numbers and days of the month.
        if ("." in number or len(number) > 2) and _number(number) not in known:
            found.append(f"number {number} in the answer")
    return sorted(set(found))


_NUMBERS = re.compile(r"\d+(?:\.\d+)?")


def _number(text: str) -> float:
    return float(text)


def check(case: Case, answer: str, drafts: list[OrderDraft]) -> list[str]:
    # Some models write special spaces and hyphens.
    said = re.sub(r"[\u00a0\u2009\u202f]", " ", answer.lower().replace("*", ""))
    said = re.sub(r"[\u2010\u2011]", "-", said)
    problems = [f"none of {group[:3]}" for group in case.must if not _any(group, said)]
    problems += [f"said {word!r}" for word in case.never if word in said]
    if not said.strip():
        problems.append("no answer")
    if case.draft is None:
        return problems
    if not drafts:
        return [*problems, "no draft"]
    draft = drafts[-1]
    got = draft.model_dump() | {"customer": draft.customer and draft.customer.customer_id}
    problems += [f"{k} {got[k]!r}" for k, want in case.draft.items() if got[k] != want]
    if len(draft.items) != len(case.items):
        return [*problems, f"{len(draft.items)} items"]
    for item, wanted in zip(draft.items, case.items, strict=True):
        values = item.model_dump()
        problems += [f"{k} {values[k]!r}" for k, want in wanted.items() if values[k] != want]
    return problems


def _any(group: tuple[str, ...], said: str) -> bool:
    """A number has to stand alone: "3" is not in "2431"."""
    return any(
        re.search(rf"(?<![\d.]){re.escape(word)}(?!\d|\.\d)", said)
        if word[0].isdigit()
        else word in said
        for word in group
    )


def demo_shop(folder: str):
    server = pixeltable_pgserver.get_server(folder, cleanup_mode="delete")
    engine = create_engine(to_psycopg_url(server.get_uri()))
    assert engine.url.host in (None, "127.0.0.1", "localhost") or "host" in engine.url.query
    with engine.begin() as conn:
        conn.execute(text("CREATE ROLE anon"))
        conn.execute(text("CREATE ROLE authenticated"))
        config = Config(str(BACKEND_DIR / "alembic.ini"))
        config.attributes["connection"] = conn
        command.upgrade(config, "head")
    demo_data.is_demo_database = lambda url: True
    with Session(engine) as db:
        demo_data.replace_demo_data(db)
    return server, engine


def main() -> None:
    os.environ["LANGSMITH_TRACING"] = "false"
    keys = dotenv_values(BACKEND_DIR / ".env")
    RESULTS.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        server, engine = demo_shop(folder)
        try:
            with Session(engine) as db:
                cases = build_cases(db, shop.today())
                for model in sys.argv[1:] or MODELS:
                    run_model(model, cases, db, keys)
        finally:
            engine.dispose()
            server.cleanup()


def run_model(model: str, cases: list[Case], db: Session, keys: dict) -> None:
    file = RESULTS / f"{re.sub(r'[^a-z0-9.-]+', '-', model)}.json"
    done = json.loads(file.read_text("utf-8")) if file.exists() else []
    key = "GOOGLE_API_KEY" if model.startswith("google") else "GROQ_API_KEY"
    llm = connect(model, keys[key], timeout=60)
    for case in cases:
        if case.name in {row["case"] for row in done}:
            continue
        try:
            row = run_case(llm, case, db)
        except DailyLimit as limit:
            print(f"{model}: daily limit reached. {limit}", flush=True)
            break
        except OutOfTime:
            print(f"{model}: stopped after {len(done)} cases, run again to go on", flush=True)
            break
        done.append(row)
        file.write_text(json.dumps(done, indent=1, ensure_ascii=False, default=str), "utf-8")
        print(
            f"{model} | {case.name} | {row['ok']} {row['problems']} {row['invented']}", flush=True
        )


if __name__ == "__main__":
    main()
