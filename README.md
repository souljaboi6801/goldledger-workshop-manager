# GoldLedger — Smart Workshop Manager

Orders, gold weights, dues and WhatsApp reminders for a gold jewellery workshop, with exact
calculations, secure login, and an AI assistant that takes orders by chat or voice.

[![CI](https://github.com/souljaboi6801/gold-due-python/actions/workflows/ci.yml/badge.svg)](https://github.com/souljaboi6801/gold-due-python/actions/workflows/ci.yml)

**[Try the live demo](https://goldledger-demo.vercel.app)**, no sign-up needed · [Roadmap](docs/ROADMAP.md) · [Decision log](docs/decisions.md)

> Portfolio demo — fictional shop and generated data.

**Status:** v2.1 is online: the Shop Assistant (chat and voice), the Morning report and a read-only
MCP server. Anything marked *planned* is not built yet.

![Dashboard: who owes gold to whom](docs/screenshots/dashboard.png)

## Background: why I rebuilt it

I built v1 for a real gold workshop. It solved a real problem and was used daily: the shop could
follow each order from the gold received to the finished piece, and see who owed gold to whom.

But I built v1 quickly, without automated tests and without a solid backend. When I went back
through it, I found two kinds of problems:

- **Calculation edge cases.** Some rare steps on bills with several items could leave a wrong gold
  balance.
- **Security gaps.** Some protection was not strong enough for an app that holds business data.

v2 is my answer to that. It keeps what worked, the screens and the workshop's rules, and rebuilds
what is underneath: a Python backend with tests, security enforced on the server, and later an AI
assistant that explains numbers but never calculates them.

The real shop is private, and none of its data is used here.

## Features

| Feature | Status |
|---|---|
| Login with password and emailed code, checked on the server | Done |
| Customers, models, employees, gold rates, expenses | Done |
| Orders: receiving → processing → completed → delivered | Done |
| Bills with several items, printing | Done |
| Gold dues, payments, reports, dashboard | Done |
| WhatsApp messages in Tanglish, live gold rates | Done |
| AI assistant by chat and voice, morning report | Done |
| New design for every screen, desktop and phone, light and dark | Done |
| One-click demo with fictional data that resets every night | Done |

## Screenshots

| New order: the weight is calculated from the touch | The bill, ready to print |
|---|---|
| ![New order form](docs/screenshots/new-order.png) | ![Bill with three items](docs/screenshots/bill.png) |
| **Gold dues** | **WhatsApp reminder, preview only in the demo** |
| ![List of customers with dues](docs/screenshots/due.png) | ![WhatsApp message preview](docs/screenshots/whatsapp-preview.png) |
| **Reports** | **Dark mode** |
| ![Reports](docs/screenshots/reports.png) | ![Dashboard in dark mode](docs/screenshots/dark-dashboard.png) |

On a phone:

<img src="docs/screenshots/phone-dashboard.png" width="260" alt="Dashboard on a phone"> <img src="docs/screenshots/phone-due.png" width="260" alt="Dues on a phone">

## Architecture

```mermaid
flowchart LR
    User([Browser]) --> Web[Next.js frontend]
    Web -->|password login| Auth[Supabase Auth]
    Web -->|API calls with token| API[FastAPI backend]
    API -->|checks token| Auth
    API --> DB[(Supabase Postgres)]
    API -->|login codes| Mail[Resend email]
    API -->|messages| WA[Twilio WhatsApp]
    Cron[GitHub Actions] -->|nightly reset, weekly health check| API
    Cron -.->|planned: morning report| API
    API -.->|planned| AI[AI agent and workflow]
```

Solid lines are built. Dotted lines are planned. The frontend and the backend are two separate Vercel
projects.

## Tech stack

- **Frontend:** Next.js 16, React 19, TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query
- **Backend:** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic
- **Database and login:** Supabase (Postgres and Auth)
- **Quality:** 525 automated backend tests (pytest), Ruff, ESLint, GitHub Actions on every push
- **Hosting:** Vercel for frontend and backend, scheduled jobs on GitHub Actions
- **AI:** LangGraph, LangChain, Gemini and Groq, Whisper, LangSmith, MCP Python SDK
- **Planned:** Sentry

## AI agents

Simple designs, chosen per job: one agent where requests are open-ended, a fixed workflow where
the steps never change. The AI never calculates a weight, due or loss: Python does, and the model
only calls typed tools and writes words. Nothing is saved or sent without the owner.

- **Shop Assistant** (one tool-calling agent, chat and voice). Answers ledger and loss questions in
  English or Tanglish and shows the records behind each answer. An order message becomes a draft
  that Python checks against the user's own words; a complete draft fills the existing order
  form, and the owner adds the bill number and saves. Voice notes are turned into text (Groq
  Whisper) that the owner edits before sending.
- **Morning Shop Workflow** (LangGraph, not an agent). At 8:00 a scheduled job runs three steps in
  parallel: yesterday's summary, a loss check and due reminder drafts. Any AI sentence with a
  number Python did not give is replaced by a plain template. The run then waits in Postgres for
  the owner, who ticks and edits the reminders on the Morning report screen; only approved ones
  are sent.
- **Guardrails.** One daily AI cost cap for the whole shop, rate limits per session, demo visits
  that can never send, and an activity log entry for every AI action with its token cost.
  LangSmith traces the agent and the workflow when a key is set.
- **MCP server.** The same read-only tools for Claude Desktop, each call in a READ ONLY database
  transaction (see below).

## Evals

**Choosing the model.** Three free models got the same 16 Tanglish and English orders (8 of them
written before the first run) and 4 questions where a wrong filter or an unknown customer could
mislead. Python checks every draft: a value the user did not say is taken out and asked for, dates
are worked out in Python, and nothing gets a default.

| Model | Before guards, 8 old | Run 1, 8 old | Run 1, 8 new (unseen) | Run 3, 8 old | Run 3, 8 new | Guard questions | Seconds per case |
|---|---|---|---|---|---|---|---|
| Gemini 3.5 Flash-Lite | 3/8, 2 wrong | 3/8, 0 wrong | 2/8, 0 wrong | 5/8, 0 wrong | 6/8, 0 wrong | 4/4 | 1.5 |
| GPT-OSS 120B (Groq) | 3/8, 3 wrong | 4/8, 0 wrong | 4/8, 0 wrong | not run (daily limit) | not run | 4/4 | 2.2 |
| Gemini 3.1 Flash-Lite | 4/8, 0 wrong | 2/8, 0 wrong | 2/8, 0 wrong | 3/8, 0 wrong | 3/8, 1 wrong* | 4/4 | 11 |

"Passed" means the draft and the answer were fully right. "Wrong" counts drafts that kept a wrong
value, such as a 2025 delivery date or a default unit, which is worse than an empty field the draft asks
for. Run 1 used the first version of the guards; the 8 new cases were written before it and were unseen
then. After run 1 the field descriptions became clearer (fineness, size in the length, not in remarks);
after run 2 a unit said right next to the length is read from the user's words. So in run 3 the new
cases were no longer unseen. *A length sent as "24 inch"; Python now splits the unit off (unit test
only). Groq's free plan stops at 100 requests a day, which ended GPT-OSS's runs 2 and 3 early.

Run 4, after the Shop Assistant's own loop replaced the eval's copy and two more reading rules were
added (a number said after its label, a full stop after a number): Gemini 3.5 Flash-Lite passed 7/8
old and 7/8 new order cases and 4/4 questions, again with no wrong value kept. It took about 4
seconds per case that day; Gemini's free plan varies.

Gemini 3.5 Flash-Lite is the main model, GPT-OSS the fallback. With the checks, no draft kept a wrong
value; the failures that remain are extra questions to the owner. Details: decisions 10 and 46.

**The full set (Phase 10 end).** 40 ledger questions and 30 orders on the demo shop, Gemini 3.5
Flash-Lite. Run 2 came after two fixes found by run 1: a Tamil case ending copied into the name
("Gowri S ku") is dropped, and the summary tool says it also holds the shop's totals.

| Set | Run 1 | Run 2 | Wrong value kept | Seconds per case (run 2) |
|---|---|---|---|---|
| Questions (11) | 11/11 | 11/11 | 0 | 1.8 |
| Guard questions (4) | 4/4 | 4/4 | 0 | 1.9 |
| Questions, more (25) | 21/25 | 22/25 | 0 | 1.9 |
| Orders (8) | 7/8 | 6/8 | 0 | 2.3 |
| Orders, new (8) | 7/8 | 8/8 | 0 | 3.8 |
| Orders, more (14) | 11/14 | 12/14 | 0 | 2.5 |
| **All 70** | **61/70 (87%)** | **63/70 (90%)** | **0** | |

In both runs the model sent 7–9 values the user never said (a default touch type, a fineness
number taken as weight); Python removed every one before the draft reached the form. The
remaining failures are a question asked again, a clip written in the remarks, or a total the
answer left out.

**Morning workflow.** 15 reminder drafts and the one recent day with an unusual loss in the demo
data: every text passed the code checks (no invented number, name first, the exact dues kept) and
the model's text was used in all of them. A second model (Gemini 3.1 Flash-Lite) scored the
reminder openings 3.9 of 5 for a natural, polite tone and the loss note 5 of 5.

**Voice.** Groq Whisper (large-v3 and turbo) wrote a test order word for word in 0.6–1.0 seconds.
The comparison on 20 real Tamil/Tanglish recordings (`evals/compare_stt.py`) is still to be run.

**In LangSmith.** The same 70 cases are a LangSmith dataset (`evals/langsmith_evals.py`), so each
run is an experiment to compare side by side. The run on 2026-12-24 (Gemini 3.5 Flash-Lite) passed
60 of the 65 cases it finished; the last 4 orders were cut off by the free plan's limit.

**Experiment: a supervisor instead of the workflow.** The morning run is a fixed LangGraph
workflow: its three steps always run, in parallel. To check that choice, `evals/supervisor_morning.py`
builds a supervisor multi-agent version: the same three steps become workers, and a supervisor
model picks the next worker each turn and says when the report is done. Both versions ran on the
same demo days, each as a LangSmith experiment on the dataset "goldledger-morning".

| Model | Version | Reports | Complete, each step once | Code checks | Requests per report | Seconds per report | Tokens per report |
|---|---|---|---|---|---|---|---|
| Gemini 3.5 Flash-Lite | Workflow | 10 | 10/10 | 10/10 | 2.1 | 6.8 | 693 |
| Gemini 3.5 Flash-Lite | Supervisor | 10 | 10/10 | 10/10 | 6.1 | 22.0 | 1,166 |
| GPT-OSS 120B (Groq) | Workflow | 8 | 8/8 | 8/8 | 2.1 | 8.7 | 1,552 |
| GPT-OSS 120B (Groq) | Supervisor | 8 | 8/8 | 8/8 | 6.1 | 43.7 | 2,442 |

The supervisor never skipped or repeated a step, so its reports were just as accurate. It was
3–5 times slower and used about 1.6 times the tokens: four extra model requests per report just to
choose an order that never changes, and the steps run one after another instead of together. The
seconds include waits for the free plans' per-minute limits. With steps that are always the same,
the workflow stays. A supervisor would pay off only if the morning run had to decide what to
check. Decision 53.

## MCP server

The ledger tools as an MCP server, read-only, for Claude Desktop or any MCP client:
search_customer, get_customer_dues, get_order, list_orders, get_daily_summary, get_loss_report.

```bash
cd backend
uv run python -m app.mcp_server        # stdio; reads DATABASE_URL from backend/.env
```

Claude Desktop (Settings → Developer → Edit config), with your own paths:

```json
{
  "mcpServers": {
    "goldledger": {
      "command": "uv",
      "args": ["--directory", "/path/to/repo/backend", "run", "python", "-m", "app.mcp_server"]
    }
  }
}
```

Use it only with the demo database. Every call runs in a READ ONLY transaction, so Postgres itself
refuses any write.

## Security

- The emailed login code is checked on the server. A correct password alone does not open the API.
- A code works once, expires after 10 minutes and locks after 3 wrong attempts.
- The database tables can be reached only through the backend.
- No secrets and no real customer data are stored in this repository.
- Login attempts, demo visits and changes inside a demo are rate-limited.
- Every page has a strict content security policy, so foreign scripts cannot run.
- A demo visitor can never send a real message.
- *Planned:* error tracking.

## Run locally

You need Python 3.12 with [uv](https://docs.astral.sh/uv/), Node.js 22, and your own
empty Supabase project with one user created in Supabase Auth.

```bash
# Backend: copy backend/.env.example to backend/.env and fill it in
cd backend
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000

# Frontend: copy frontend/.env.example to frontend/.env.local and fill it in
cd frontend
npm install
npm run dev
```

Tests: `cd backend && uv run pytest`. Some tests read a seeded demo database.

The demo data script only runs on this project's own demo database, so your copy starts empty.

## What I learned

- **Passing tests do not prove a number is right.** Every bill showed a "Previous Due" of 0, because v1
  never saved that value. The tests passed, as none of them asked. Comparing a printed bill with the
  dues page showed it. Now one test checks the bill against the customer's real total.
- **One rule, one place.** The same due was calculated on several screens, and they disagreed after an
  overpayment. Now all screens share one function, and a test compares them after every kind of change.
- **A check in the browser is not security.** v1 checked the login code only in the screens. In v2 the
  server refuses every request until the code is confirmed.
- **Rebuild in small steps.** I moved one part at a time to the new backend, each with its own tests,
  so the app worked the whole time.
- **A public demo is its own feature.** It needed its own login, limits, a nightly reset and a
  guarantee that no message is ever sent.
