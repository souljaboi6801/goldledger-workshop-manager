# GoldLedger — Smart Workshop Manager

Orders, gold weights, dues and WhatsApp reminders for a gold jewellery workshop, with exact
calculations, secure login and (soon) an AI assistant.

**Live demo** (coming with v2.0) · **2-min video** (coming with v2.1) · [Roadmap](docs/ROADMAP.md) · [Decision log](docs/decisions.md)

> Portfolio demo — fictional shop and generated data.

**Status:** v2 is in progress. The login and the backend foundation are done; the screens are
moving to the new backend one by one. Anything marked *planned* is not built yet.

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
| Customers, models, employees, gold rates, expenses | In progress |
| Orders: receiving → processing → completed → delivered | Planned for v2.0 |
| Bills with several items, printing | Planned for v2.0 |
| Gold dues, payments, reports, dashboard | Planned for v2.0 |
| WhatsApp messages in Tanglish, live gold rates | Planned for v2.0 |
| AI assistant by chat and voice, morning report | Planned for v2.1 |
| New design for every screen | Planned for v2.2 |

Screenshots: *to be added*.

## Architecture

```mermaid
flowchart LR
    User([Browser]) --> Web[Next.js frontend]
    Web -->|password login| Auth[Supabase Auth]
    Web -->|API calls with token| API[FastAPI backend]
    API -->|checks token| Auth
    API --> DB[(Supabase Postgres)]
    API -->|login codes| Mail[Resend email]
    API -.->|planned| WA[Twilio WhatsApp]
    Cron[GitHub Actions] -.->|planned: nightly reset, morning report| API
    API -.->|planned| AI[AI agent and workflow]
```

Solid lines are built. Dotted lines are planned.

## Tech stack

- **Frontend:** Next.js 16, React 19, TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query
- **Backend:** Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0, Alembic
- **Database and login:** Supabase (Postgres and Auth)
- **Quality:** pytest, Ruff, ESLint
- **Planned:** Vercel hosting, GitHub Actions, Sentry, LangGraph, LangSmith

## AI agents

*Planned for v2.1.* One tool-calling agent for open questions and new orders, and one fixed
workflow for the morning report. Python calculates every number; the AI only calls tools and
writes text. Nothing is saved or sent without a person confirming it.

## Evals

*Planned for v2.1.* Results for ledger questions, Tanglish orders, voice samples and reminder
drafts will be shown here.

## Security

- The emailed login code is checked on the server. A correct password alone does not open the API.
- A code works once, expires after 10 minutes and locks after 3 wrong attempts.
- The database tables can be reached only through the backend.
- No secrets and no real customer data are stored in this repository.
- *Planned:* rate limits, security headers and error tracking.

## Run locally

You need Python 3.12 with [uv](https://docs.astral.sh/uv/), Node.js 20 or later, and your own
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

*To be added: demo data for your own project.*

## What I learned

*To be written when v2.0 is live.*
