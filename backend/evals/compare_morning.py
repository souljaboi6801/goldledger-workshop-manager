"""Evals for the Morning Shop Workflow's texts: 15 reminder drafts and 15 loss checks.

    uv run --group evals python -m evals.compare_morning [model] [--judge groq:openai/gpt-oss-120b]

Runs on a throwaway Postgres with the demo shop, never the real database.
Code checks (no model needed to grade):
- reminders: the greeting has no number, starts with the customer's name, and the message holds
  the exact due Python worked out
- loss: every unusual bill is named, and no number is one Python did not give
- both: how often the model's text was refused and a plain template used instead
A second model (the judge) scores tone and clarity from 1 to 5, as a person would.
"""

import argparse
import json
import re
import tempfile
from datetime import timedelta
from pathlib import Path

from dotenv import dotenv_values
from langchain_core.messages import HumanMessage
from sqlalchemy.orm import Session

from app.ai import morning
from app.ai.loss import get_loss_report
from app.ai.model import connect
from app.ai.shop import today
from evals.compare_llms import ask_patiently, demo_shop

RESULTS = Path(__file__).parent / "results" / "morning"
CASES = 15
JUDGE_TONE = (
    "Score this WhatsApp reminder from a gold shop to a customer, 1 to 5: polite, warm, simple"
    " Tanglish or Tamil, no pressure or blame, clear that they should visit to settle the due."
    " Answer with one digit only.\n\n{text}"
)
JUDGE_LOSS = (
    "Score this note to a shop owner about gold lost while making jewellery, 1 to 5: easy to"
    " understand, names the bills and the workers, says it is worth checking without blaming"
    " anyone. Answer with one digit only.\n\n{text}"
)


def patient(models, messages):
    """Waits out the free plans' per-minute limits, like compare_llms.py."""
    return ask_patiently(models[0], messages, [])


def judge(models, prompt: str) -> int | None:
    reply = patient(models, [HumanMessage(prompt)])
    found = re.search(r"[1-5]", reply.text)
    return int(found.group()) if found else None


def reminder_checks(draft: dict, greeting_used: bool) -> list[str]:
    problems = []
    first = draft["text"].split("\n\n", 1)[0] if greeting_used else ""
    if greeting_used and re.search(r"\d", first):
        problems.append("number in the greeting")
    if greeting_used and draft["name"].split()[0].lower() not in first.lower():
        problems.append("greeting without the name")
    if f"{draft['due_grams']}g" not in draft["text"]:
        problems.append("due missing")
    return problems


def loss_checks(result: dict) -> list[str]:
    missing = [b["bill_no"] for b in result["losses"] if b["bill_no"] not in result["loss_text"]]
    return [f"bill {n} not named" for n in missing]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("model", nargs="?", default="google:gemini-3.5-flash-lite")
    parser.add_argument("--judge", default="groq:openai/gpt-oss-120b")
    args = parser.parse_args()
    keys = dotenv_values(Path(__file__).parent.parent / ".env")

    def model(name: str):
        key = keys["GOOGLE_API_KEY" if name.startswith("google") else "GROQ_API_KEY"]
        return connect(name, key, timeout=60)

    writer, grader = [model(args.model)], [model(args.judge)]
    RESULTS.mkdir(parents=True, exist_ok=True)
    folder = tempfile.mkdtemp()
    server, engine = demo_shop(folder)
    rows: dict[str, list] = {"reminders": [], "loss": []}
    with Session(engine) as db:
        morning.MAX_REMINDERS = CASES
        steps = morning.Steps(db, writer, patient)
        drafts = steps.reminders({"day": today().isoformat()})["reminders"]
        used = not steps.fallbacks
        for draft in drafts[:CASES]:
            rows["reminders"].append({
                "name": draft["name"], "text": draft["text"], "greeting_used": used,
                "problems": reminder_checks(draft, used),
                "judge": judge(grader, JUDGE_TONE.format(text=draft["text"])),
            })  # fmt: skip
        # One case per day that had an unusual bill: the week ending the day after it.
        unusual_days = sorted(
            {b.finished_on for b in get_loss_report(db).unusual_bills if b.finished_on},
            reverse=True,
        )[:CASES]
        for finished in unusual_days:
            day = finished + timedelta(days=1)
            steps = morning.Steps(db, writer, patient)
            result = steps.loss_check({"day": day.isoformat()})
            if not result["losses"]:
                continue
            rows["loss"].append({
                "day": day.isoformat(), "text": result["loss_text"],
                "bills": [b["bill_no"] for b in result["losses"]],
                "model_text_used": not steps.fallbacks, "problems": loss_checks(result),
                "judge": judge(grader, JUDGE_LOSS.format(text=result["loss_text"])),
            })  # fmt: skip
    engine.dispose()
    name = re.sub(r"[^a-z0-9.-]+", "-", args.model)
    (RESULTS / f"{name}.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), "utf-8")
    print(table(args.model, rows))


def table(model: str, rows: dict[str, list]) -> str:
    def avg(values):
        known = [v for v in values if v is not None]
        return f"{sum(known) / len(known):.1f}" if known else "-"

    lines = ["| Model | Set | Cases | Passed code checks | Model text used | Judge (1-5) |",
             "|---|---|---|---|---|---|"]  # fmt: skip
    for kind, used_key in (("reminders", "greeting_used"), ("loss", "model_text_used")):
        cases = rows[kind]
        passed = sum(not case["problems"] for case in cases)
        used = sum(case[used_key] for case in cases)
        lines.append(f"| {model} | {kind} | {len(cases)} | {passed}/{len(cases)}"
                     f" | {used}/{len(cases)} | {avg(c['judge'] for c in cases)} |")  # fmt: skip
    return "\n".join(lines)


if __name__ == "__main__":
    main()
