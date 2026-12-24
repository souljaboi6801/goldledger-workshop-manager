"""Experiment: the Morning Shop Workflow against a supervisor multi-agent version of it.

    uv run --group evals python -m evals.supervisor_morning [model] [--days 8] [--no-langsmith]

The workflow (app/ai/morning.py) runs its three steps in parallel, always. The supervisor version
gives the same three steps to "workers" and lets a supervisor model choose, turn by turn, which
worker runs next and when the report is finished. The workers are the workflow's own steps, so
Python still works out every number; only the order of the steps is left to the model.

Both get the same days of the demo shop, on a throwaway Postgres, never a real database. Each
version is one LangSmith experiment on the dataset "goldledger-morning" (when LANGSMITH_API_KEY is
set), and the results are saved in evals/results/supervisor/.

Accuracy: the report has all three parts, each step ran exactly once, and the same code checks as
compare_morning.py pass. Latency: seconds per report. Cost: model requests and tokens, priced at the
app's AI_PRICE_* settings.
"""

import argparse
import json
import os
import re
import tempfile
import time
from datetime import timedelta
from pathlib import Path
from typing import Any

from dotenv import dotenv_values
from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from sqlalchemy.orm import Session

from app.ai import morning
from app.ai.budget import Usage
from app.ai.loss import get_loss_report
from app.ai.model import connect
from app.ai.shop import today
from evals.compare_llms import ask_patiently, demo_shop
from evals.compare_morning import loss_checks, reminder_checks

RESULTS = Path(__file__).parent / "results" / "supervisor"
DATASET = "goldledger-morning"
STEPS = ("summary", "loss_check", "reminders")
# A supervisor that never says "finish" is stopped after this many turns.
MAX_TURNS = 6

SUPERVISOR = """You lead a small team that prepares the morning report for a gold workshop owner.
Workers:
- summary: yesterday's work, late bills and dues
- loss_check: bills that lost more gold than usual last week
- reminders: WhatsApp reminder drafts for customers who owe gold
The report needs all three parts, each made once. Choose the next worker, or finish when all
three are done. Answer with one word only: summary, loss_check, reminders or finish."""


class SupervisorState(morning.MorningState, total=False):
    done: list[str]
    route: str
    turns: int
    wrong_routes: int


class Meter:
    """Counts every model request of one report: requests, tokens and seconds."""

    def __init__(self) -> None:
        self.requests: list[dict] = []

    def asker(self, models, messages):
        return ask_patiently(models[0], messages, self.requests)

    def usage(self) -> Usage:
        good = [r for r in self.requests if not r["error"]]
        return Usage(
            input_tokens=sum(r["tokens_in"] for r in good),
            output_tokens=sum(r["tokens_out"] for r in good),
        )


def build_supervisor(db: Session, models, asker):
    """The same steps as the workflow, run one at a time in the order a supervisor chooses."""
    steps = morning.Steps(db, models, asker)

    def supervisor(state: SupervisorState) -> SupervisorState:
        done = state.get("done", [])
        turns = state.get("turns", 0) + 1
        if turns > MAX_TURNS:
            return {"route": "finish", "turns": turns}
        reply = asker(
            models,
            [
                SystemMessage(SUPERVISOR),
                HumanMessage(f"Done so far: {', '.join(done) or 'nothing'}. Next?"),
            ],
        )
        found = re.search(r"summary|loss_check|reminders|finish", reply.text.lower())
        route = found.group() if found else "finish"
        wrong = state.get("wrong_routes", 0)
        if route in done or not found or (route == "finish" and len(set(done)) < len(STEPS)):
            wrong += 1
        return {"route": route, "turns": turns, "wrong_routes": wrong}

    def worker(name: str):
        step = getattr(steps, name)

        def run(state: SupervisorState) -> SupervisorState:
            return {**step(state), "done": [*state.get("done", []), name]}

        return run

    graph = StateGraph(SupervisorState)
    graph.add_node("supervisor", supervisor)
    for name in STEPS:
        graph.add_node(name, worker(name))
        graph.add_edge(name, "supervisor")
    graph.add_edge(START, "supervisor")
    graph.add_conditional_edges(
        "supervisor",
        lambda state: state["route"],
        {**{name: name for name in STEPS}, "finish": END},
    )
    return graph.compile(name="morning_supervisor")


def run_version(version: str, db: Session, models, day: str) -> dict[str, Any]:
    meter = Meter()
    started = time.monotonic()
    if version == "workflow":
        # The real workflow; it stops at the owner's approval, where the report is complete.
        graph = morning.build(db, models, InMemorySaver(), meter.asker)
        state = graph.invoke({"day": day, "demo": True}, morning.config(f"exp-{day}"))
        ran = list(STEPS)
        wrong = 0
    else:
        graph = build_supervisor(db, models, meter.asker)
        state = graph.invoke({"day": day, "demo": True})
        ran = state.get("done", [])
        wrong = state.get("wrong_routes", 0)
    seconds = round(time.monotonic() - started, 1)
    usage = meter.usage()
    return {
        "version": version,
        "day": day,
        "steps_ran": ran,
        "wrong_routes": wrong,
        "summary": state.get("summary"),
        "summary_text": state.get("summary_text"),
        "losses": state.get("losses"),
        "loss_text": state.get("loss_text"),
        "reminders": state.get("reminders"),
        "seconds": seconds,
        "requests": len([r for r in meter.requests if not r["error"]]),
        "tokens_in": usage.input_tokens,
        "tokens_out": usage.output_tokens,
        "cost_usd": round(usage.cost_usd, 6),
    }


def grade(result: dict[str, Any]) -> dict[str, Any]:
    complete = all(result.get(k) is not None for k in ("summary_text", "loss_text", "reminders"))
    once = sorted(result["steps_ran"]) == sorted(STEPS)
    problems = []
    if complete:
        for draft in result["reminders"]:
            # Without the model's greeting, the text starts with the plain message's வணக்கம்.
            problems += reminder_checks(draft, not draft["text"].startswith("வணக்கம்"))
        problems += loss_checks(result)
    return {
        "complete": complete,
        "each_step_once": once,
        "checks_passed": complete and not problems,
        "problems": problems,
    }


def report_days(db: Session, count: int) -> list[str]:
    """The days after the demo shop's unusual losses, so the loss step has work, then the last
    days before today, so the supervisor also meets ordinary mornings."""
    unusual = sorted(
        {b.finished_on for b in get_loss_report(db).unusual_bills if b.finished_on}, reverse=True
    )
    days = [d + timedelta(days=1) for d in unusual] + [
        today() - timedelta(days=n) for n in range(count)
    ]
    return [d.isoformat() for d in dict.fromkeys(days)][:count]


def table(model: str, rows: list[dict]) -> str:
    lines = [
        "| Version | Reports | Complete | Each step once | Code checks | Wrong routes"
        " | Requests per report | Seconds per report | Tokens per report | Cost per report |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for version in ("workflow", "supervisor"):
        mine = [r for r in rows if r["version"] == version]
        n = len(mine) or 1

        def total(key, mine=mine):
            return sum(r[key] for r in mine)

        lines.append(
            f"| {version} | {len(mine)} | {sum(r['complete'] for r in mine)}/{len(mine)}"
            f" | {sum(r['each_step_once'] for r in mine)}/{len(mine)}"
            f" | {sum(r['checks_passed'] for r in mine)}/{len(mine)} | {total('wrong_routes')}"
            f" | {total('requests') / n:.1f} | {total('seconds') / n:.1f}"
            f" | {(total('tokens_in') + total('tokens_out')) / n:.0f}"
            f" | ${total('cost_usd') / n:.5f} |"
        )
    return f"Model: {model}\n\n" + "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("model", nargs="?", default="google:gemini-3.5-flash-lite")
    parser.add_argument("--days", type=int, default=8)
    parser.add_argument("--no-langsmith", action="store_true")
    args = parser.parse_args()
    keys = dotenv_values(Path(__file__).parent.parent / ".env")
    key = keys["GOOGLE_API_KEY" if args.model.startswith("google") else "GROQ_API_KEY"]
    models = [connect(args.model, key, timeout=60)]
    use_langsmith = bool(keys.get("LANGSMITH_API_KEY")) and not args.no_langsmith
    if use_langsmith:
        os.environ["LANGSMITH_API_KEY"] = keys["LANGSMITH_API_KEY"]
        os.environ["LANGSMITH_TRACING"] = "true"
    RESULTS.mkdir(parents=True, exist_ok=True)
    rows: list[dict] = []
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp:
        server, engine = demo_shop(temp)
        try:
            with Session(engine) as db:
                morning.MAX_REMINDERS = 5  # the same for both versions; fewer tokens
                days = report_days(db, args.days)
                if use_langsmith:
                    rows = run_in_langsmith(args.model, db, models, days)
                else:
                    for version in ("workflow", "supervisor"):
                        for day in days:
                            result = run_version(version, db, models, day)
                            rows.append({**result, **grade(result)})
        finally:
            engine.dispose()
            server.cleanup()
    name = re.sub(r"[^a-z0-9.-]+", "-", args.model)
    (RESULTS / f"{name}.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), "utf-8")
    print(table(args.model, rows))


def run_in_langsmith(model: str, db: Session, models, days: list[str]) -> list[dict]:
    """One experiment per version on the same dataset, so LangSmith shows them side by side."""
    from langsmith import Client, evaluate

    client = Client()
    if not client.has_dataset(dataset_name=DATASET):
        client.create_dataset(DATASET, description="Days for the morning report experiment")
    known = {e.inputs["day"] for e in client.list_examples(dataset_name=DATASET)}
    new = [{"inputs": {"day": d}} for d in days if d not in known]
    if new:
        client.create_examples(dataset_name=DATASET, examples=new)
    examples = [e for e in client.list_examples(dataset_name=DATASET) if e.inputs["day"] in days]
    rows: list[dict] = []

    def score(key: str):
        def evaluator(outputs: dict) -> dict:
            return {"key": key, "score": float(outputs[key])}

        evaluator.__name__ = key
        return evaluator

    keys = ("complete", "each_step_once", "checks_passed", "wrong_routes", "requests",
            "cost_usd")  # fmt: skip
    for version in ("workflow", "supervisor"):

        def target(inputs: dict, version=version) -> dict:
            result = run_version(version, db, models, inputs["day"])
            row = {**result, **grade(result)}
            rows.append(row)
            return row

        evaluate(
            target,
            data=examples,
            evaluators=[score(k) for k in keys],
            experiment_prefix=f"morning-{version}-{model.replace(':', '-')}",
            metadata={"model": model, "version": version},
            max_concurrency=0,
        )
    return rows


if __name__ == "__main__":
    main()
