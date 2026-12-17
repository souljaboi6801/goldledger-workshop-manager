"""The Shop Assistant's 70 eval cases as a LangSmith dataset and experiment.

    uv run --group evals python -m evals.langsmith_evals [model] [--groups "order;order, more"]

Needs LANGSMITH_API_KEY (and the model's key) in backend/.env. The first run uploads the dataset
"goldledger-assistant"; later runs reuse it. Every run is one experiment, so models and code
changes can be compared side by side in LangSmith. The checks are the same code checks as
compare_llms.py, run on a throwaway Postgres with the demo shop, never the real database.
"""

import argparse
import os
import tempfile
from pathlib import Path

from dotenv import dotenv_values
from langsmith import Client, evaluate
from sqlalchemy.orm import Session

from app.ai import shop
from app.ai.model import connect
from evals.cases import build_cases
from evals.compare_llms import demo_shop, run_case

DATASET = "goldledger-assistant"


def passed(outputs: dict) -> dict:
    return {"key": "passed", "score": int(not outputs.get("problems"))}


def nothing_invented(outputs: dict) -> dict:
    """Values the model sent that neither the user nor a tool gave."""
    return {"key": "nothing_invented", "score": int(not outputs.get("invented"))}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("model", nargs="?", default="google:gemini-3.5-flash-lite")
    parser.add_argument("--groups", help='separated by ";"')
    args = parser.parse_args()
    keys = dotenv_values(Path(__file__).parent.parent / ".env")
    if not keys.get("LANGSMITH_API_KEY"):
        raise SystemExit("Add LANGSMITH_API_KEY to backend/.env first.")
    os.environ["LANGSMITH_API_KEY"] = keys["LANGSMITH_API_KEY"]
    os.environ["LANGSMITH_TRACING"] = "true"
    groups = args.groups and {g.strip() for g in args.groups.split(";")}
    model = connect(
        args.model, keys["GOOGLE_API_KEY" if args.model.startswith("google") else "GROQ_API_KEY"]
    )
    client = Client()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp:
        server, engine = demo_shop(temp)
        try:
            with Session(engine) as db:
                cases = {c.name: c for c in build_cases(db, shop.today())}
                if not client.has_dataset(dataset_name=DATASET):
                    client.create_dataset(
                        DATASET, description="Shop Assistant questions and orders"
                    )
                    client.create_examples(
                        dataset_name=DATASET,
                        examples=[
                            {"inputs": {"case": c.name, "text": c.text},
                             "metadata": {"group": c.group}}
                            for c in cases.values()
                        ],
                    )  # fmt: skip
                wanted = [
                    e for e in client.list_examples(dataset_name=DATASET)
                    if e.inputs["case"] in cases
                    and (not groups or cases[e.inputs["case"]].group in groups)
                ]  # fmt: skip

                def target(inputs: dict) -> dict:
                    return run_case(model, cases[inputs["case"]], db)

                evaluate(
                    target,
                    data=wanted,
                    evaluators=[passed, nothing_invented],
                    experiment_prefix=args.model.replace(":", "-"),
                    metadata={"model": args.model},
                    max_concurrency=0,
                )
        finally:
            engine.dispose()
            server.cleanup()


if __name__ == "__main__":
    main()
