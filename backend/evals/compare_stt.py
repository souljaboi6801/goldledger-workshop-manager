"""Compare speech-to-text providers on the owner's own voice notes (decision 48).

Record the 20 lines in docs/voice-samples.md as backend/evals/voice/01.m4a … 20.m4a (any common
audio format), then run:

    uv run --group evals python -m evals.compare_stt
    uv run --group evals python -m evals.compare_stt groq:whisper-large-v3-turbo   # one only

Scores per provider, from what matters in this shop:
- word error rate: words wrong, missing or extra, after making the spelling plain
- numbers: the share of numbers (grams, touch, bill numbers) heard exactly
- key words: the share of names and shop words (touch, seal, kokki…) heard
The recordings stay on this computer; only the scores and transcripts are saved.
"""

import argparse
import json
import mimetypes
import re
import sys
import time
from pathlib import Path

from app.ai import voice

ROOT = Path(__file__).parent
VOICE = ROOT / "voice"
RESULTS = ROOT / "results" / "stt"
SAMPLES = ROOT.parent.parent / "docs" / "voice-samples.md"
PROVIDERS = ("groq:whisper-large-v3", "groq:whisper-large-v3-turbo", "google:gemini-3.5-flash-lite")
SHOP_WORDS = {
    "touch", "half", "full", "purity", "fineness", "karat", "carat", "seal", "gram", "inch",
    "size", "kokki", "saedham", "theermanam", "edai", "due", "delivery", "balance", "bill",
    "chain", "ring", "bangle", "anklet", "kolusu", "thangam", "nalaiku", "velli", "loss",
}  # fmt: skip
_NUMBER = re.compile(r"\d+(?:\.\d+)?")


def expected_lines(path: Path = SAMPLES) -> dict[str, str]:
    """The '| 01 | words | what it tests |' rows of docs/voice-samples.md."""
    rows = re.findall(r"^\|\s*(\d{2})\s*\|\s*(.+?)\s*\|", path.read_text("utf-8"), re.M)
    return dict(rows)


def plain(text: str) -> list[str]:
    text = text.lower().replace("-", " ")
    text = re.sub(r"(\d),(\d)", r"\1\2", text)
    return re.findall(r"\d+(?:\.\d+)?|[a-z]+|[^\W\d_]+", text)


def word_error_rate(expected: str, heard: str) -> float:
    """Edits needed to turn what was heard into what was said, per word said."""
    want, got = plain(expected), plain(heard)
    row = list(range(len(got) + 1))
    for i, word in enumerate(want, 1):
        previous, row[0] = row[0], i
        for j, other in enumerate(got, 1):
            current = min(row[j] + 1, row[j - 1] + 1, previous + (word != other))
            previous, row[j] = row[j], current
    return row[-1] / max(len(want), 1)


def share_found(wanted: list[str], heard: str) -> float | None:
    if not wanted:
        return None
    words = plain(heard)
    return sum(w in words for w in wanted) / len(wanted)


def key_words(expected: str) -> list[str]:
    """Names (capitalised words) and shop words."""
    names = [w.lower() for w in re.findall(r"\b[A-Z][a-z]+\b", expected)]
    return list(dict.fromkeys(names + [w for w in plain(expected) if w in SHOP_WORDS]))


def score(expected: str, heard: str) -> dict:
    return {
        "wer": word_error_rate(expected, heard),
        "numbers": share_found(_NUMBER.findall(expected), heard),
        "key_words": share_found(key_words(expected), heard),
    }


def average(values: list[float | None]) -> float:
    known = [v for v in values if v is not None]
    return sum(known) / len(known) if known else 0.0


def run(provider: str, lines: dict[str, str]) -> list[dict]:
    name, model = provider.split(":", 1)
    results = []
    for number, expected in lines.items():
        files = sorted(VOICE.glob(f"{number}.*"))
        if not files:
            continue
        audio = files[0].read_bytes()
        mime = mimetypes.guess_type(files[0].name)[0] or "audio/mp4"
        started = time.monotonic()
        try:
            heard = voice.transcribe(audio, mime, (), provider=name, model=model)
        except Exception as error:  # one failed note must not stop the comparison
            heard = f"<failed: {type(error).__name__}>"
        seconds = time.monotonic() - started
        results.append({"sample": number, "expected": expected, "heard": heard,
                        "seconds": round(seconds, 2), **score(expected, heard)})  # fmt: skip
        print(f"{provider} {number}: {heard}", flush=True)
    return results


def table(all_results: dict[str, list[dict]]) -> str:
    rows = [
        "| Provider | Samples | Word error rate | Numbers right | Key words right | Seconds |",
        "|---|---|---|---|---|---|",
    ]
    for provider, results in all_results.items():
        rows.append(
            f"| {provider} | {len(results)} | {average([r['wer'] for r in results]):.0%}"
            f" | {average([r['numbers'] for r in results]):.0%}"
            f" | {average([r['key_words'] for r in results]):.0%}"
            f" | {average([r['seconds'] for r in results]):.1f} |"
        )
    return "\n".join(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("providers", nargs="*", default=PROVIDERS)
    args = parser.parse_args()
    lines = expected_lines()
    if not any(VOICE.glob("*.*")):
        sys.exit(f"No recordings yet: record docs/voice-samples.md into {VOICE}")
    RESULTS.mkdir(parents=True, exist_ok=True)
    all_results = {}
    for provider in args.providers:
        all_results[provider] = run(provider, lines)
        out = RESULTS / f"{provider.replace(':', '-').replace('/', '-')}.json"
        out.write_text(json.dumps(all_results[provider], ensure_ascii=False, indent=1), "utf-8")
    report = table(all_results)
    (RESULTS / "table.md").write_text(report + "\n", "utf-8")
    print(report)


if __name__ == "__main__":
    main()
