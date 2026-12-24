# Plan — v2 rebuild: Next.js API + Prisma → FastAPI (Python)

Status legend: [ ] todo  [x] done. Update this file at the end of each phase.

Run order: Phases 1 → 7, then 9, then 10, then 8. The UI redesign comes after the AI
features so the chat and approval screens get the new design too.

## Milestones
- **v2.0 Public:** Phases 1–7 + Phase 9 (deploy + demo login)
- **v2.1 AI:** Phase 10
- **v2.2 Polish:** Phase 8 (UI redesign) + MCP server + optional multi-agent experiment

Note: v2.0 deploys with the current UI; Phase 9 steps are re-run after later milestones.

## Phase 0 — Safe copy setup
- [x] Repo cloned, remote points to gold-due-python only, pre-push guard installed
- [x] frontend/ + backend/ structure, root CLAUDE.md, this plan
- [x] backend/.env.example and frontend/.env.example (names only)
- [x] gold-due-dev created, empty schema pushed, RLS on all tables
- [x] Demo seed data generated (no real client data)
- [x] Client name removed from code (SHOP_NAME env)
- [x] Admin user created in dev Supabase Auth
- [x] MCPs (Supabase, Context7, shadcn, Playwright, Figma) and skills installed
Done when: the app runs locally on demo data and nothing points to live.

## Phase 1 — Backend foundation + weight maths
- [x] FastAPI skeleton: app/main.py, config.py, db.py, models/, schemas/, routers/,
      services/, tests/
- [x] SQLAlchemy models mapped exactly to the existing tables (see CLAUDE.md traps)
- [x] Alembic baseline; autogenerate shows zero differences
- [x] gold-due-dev stamped with the baseline (0001); 0002 locks alembic_version (RLS on, no
      access for anon/authenticated)
- [x] services/weight_calc.py ported with Decimal (half/full/purity, floor to 2)
- [x] Unit tests for every formula + edge cases
- [x] Golden test: recompute weights for all DB orders = stored values
- [x] GET /health checks the DB
Done when: golden test passes 100%.

## Phase 2 — Auth + server-side 2FA
- [x] JWT verification dependency (Supabase JWKS), 401 on missing/invalid token
- [x] POST /auth/request-otp and /auth/verify-otp ported (10-min expiry, single use,
      3 wrong attempts = locked, code mailed to ADMIN_2FA_EMAIL via Resend)
- [x] Server-side 2FA: after verify-otp, record the token's session_id as verified
      (new table two_factor_sessions — ASK before creating); every protected endpoint
      requires a verified session
- [x] frontend/lib/api.ts: fetch wrapper with NEXT_PUBLIC_API_URL + Bearer token
- [x] Login page switched to the new flow (no second password sign-in), same look
- [x] CORS limited to the frontend URL
Done when: login works end to end and an API call without 2FA is rejected.

## Phase 3 — Masters
- [x] Customers (incl. by-code, by-phone, customer orders), models, employees,
      rates (+bulk), expense types, expenses
- [x] Tests for each router; frontend master screens switched to Python
Done when: all master screens work on the Python API.

## Phase 4 — Orders lifecycle
- [x] Create/bulk-submit, next-token, check-bill, bill-group, edit, add-weight, assign
- [x] Processing, confirm-processing, complete, complete-batch, completed-status
- [x] Deliver, deliver-batch, history
- [x] Tests compare totals/balances with the current Prisma logic
- [x] Multi-instance safety for bills (APPROVED — additive, existing data unchanged; any
      migration is shown before it is applied):
      The primary row only has to be the SAME row on every read. It does not have to be the
      first one created. Lowest id gives that as long as a bill's set of rows never grows.
      1. One helper picks the primary row (lowest id) and every router/service uses it.
      2. All items of a bill are created in one request and one transaction, with ids
         assigned in item order by that one process (as bulk-submit does today).
      3. No rows join an existing bill later: creating or renaming to a billNo that is
         already used returns an error. Checked on the server under a Postgres advisory
         transaction lock (works with the 6543 pooler); today only the browser checks.
      4. complete-batch runs in ONE transaction that locks the bill's rows, then the
         customer row (SELECT ... FOR UPDATE). It rejects items that are no longer in
         processing, so the due is added exactly once.
      5. Tests on a local Postgres: ids out of creation order, two last batches completed
         at once, the same batch sent twice, two bills submitted with the same number.
- [x] Fix both multi-item bugs in docs/known-issues-v1.md (add-weight on a
      non-primary item, deleting the primary item), with tests that show the old wrong
      result and the new correct one
- [x] Fix three more v1 bill bugs found on the way (known-issues-v1.md, sections 3 to 5)
- [x] All 7 order tabs + edit-orders switched (Due tab: payments follow in Phase 5, WhatsApp in
      Phase 6)
Done when: a full order goes receiving → delivered with identical numbers.

## Phase 5 — Due, payments, reports, dashboard
- [x] Due payment, due logic (primary row rule), customer totalDue updates
- [x] Every totalDue change (payment, add-weight, order delete) locks the customer row first,
      so two instances cannot overwrite each other (APPROVED, with the Phase 4 item)
- [x] Reports: due, due-detail, due-payments, delivery, receiving-pending, general
- [x] Dashboard due-trend
- [x] Golden test: every customer's due in Python = current app value
Done when: due numbers match the old app exactly, except where v1 was wrong
(docs/known-issues-v1.md, sections 6-10).

## Phase 6 — WhatsApp, gold rate
- [x] WhatsApp: single alert, bulk alert with preview, delivery message, due update
      (Tanglish, grouped by bill, max 10 bills) — sandbox, demo data, my number only
- [x] Gold rate: live (spot × USD-INR × 1.20), auto-update, history
- No automatic due-reminders job: the Phase 10 morning workflow replaces it
Done when: test messages arrive on my number only.

## Phase 7 — Cleanup + go-live readiness
- [x] Remove frontend/app/api/*, Prisma and unused npm packages (Zod stays, only for the
      checks in the forms)
- [x] Frontend and backend ready for Vercel (FastAPI on the Python runtime, no Dockerfile);
      the deployment itself is Phase 9
- [x] Full side-by-side check: old app vs new app on the same data
- No cut-over plan: this project is a portfolio demo and does not replace v1
Done when: I sign off.

## Phase 8 — Modern UI redesign
- [x] Design direction proposed in Figma — I approve
- [x] Design system and shared components
- [x] App shell, login + 2FA, dashboard
- [x] Login page redesign with the two-entry layout (see Phase 9, Demo access): the demo
      button is the clear main action; the admin login is visible but secondary.
- [x] Orders (all 7 tabs), edit orders, due, expense, reports
- [x] Masters and bill/print views
- [x] Responsive and accessibility check, screenshot gallery in docs/screenshots/
      for the portfolio README
Done when: every screen is redesigned, all flows still work, and I sign off.

## Phase 9 — Deployment (portfolio)
- [x] Demo seed ported to Python (backend/scripts/seed_demo.py), since Prisma is gone;
      it refuses to run on any DB other than gold-due-dev
- [x] Demo access (recruiters never log in), online since 2026-12-16; the v2.1 points follow:
      • Login page has TWO ways in:
        - Primary: a big "Try the live demo" button with "No sign-up needed" under it.
          One click creates a demo session and opens the dashboard.
        - Secondary: a smaller "Admin login (email + 2FA)" section below an "or"
          divider. Admin keeps full server-side 2FA.
      • Demo session: a pass from our API (decision 37); 2FA skipped ONLY for it; session
        expires after a few hours; rate limits and the daily AI cap (v2.1) are applied
        per demo session.
      • Abuse limits: new demo sessions are also limited per IP address, so clicking the
        button again does not give unlimited AI use.
      • Demo rules: WhatsApp/email never actually sent (preview only); everything can
        be tried; data resets nightly.
      • A slim "Demo mode — data resets every night" banner on every page, with a link
        to the GitHub repo (and to the 2-minute video from v2.1).
      • v2.1: a short welcome hint on first visit, e.g. "Try asking: How much gold is due from
        Ramesh?" or tap 🎤 and speak an order.
      • v2.1: friendly message when the daily AI limit is reached: "Today's AI demo limit is
        reached — watch the 2-minute video instead" with the video link.
      • Works on mobile.
- [x] Label under the demo button: "Portfolio demo · fictional shop and data"
- [x] "About this project" page in the app (linked from the login page and the demo
      banner), in first person: what the app does, that v1 was built for a real
      workshop, why v2 was rebuilt, that the demo uses a fictional shop and
      generated data, links to GitHub and the decisions log (the video link follows in v2.1)
- [x] Rate limiting on the auth endpoints (request-otp, verify-otp) and on demo session
      creation
- [x] Protected job endpoints: /jobs/reset-demo, and /jobs/morning-run (added in Phase 10). /health stays
      public for the uptime monitor and shows only ok/not ok
- [x] GitHub Actions (all four workflows in .github/workflows; morning-run added 2026-12-17):
      - ci.yml: ruff + pytest (backend), lint + build (frontend) on every push/PR
      - keepalive: weekly call to /health so Supabase never pauses (running since 2026-12-16)
      - reset-demo: nightly call to /jobs/reset-demo (running since 2026-12-16)
      - morning-run (v2.1): daily, starts the Phase 10 morning workflow. It drafts the due
        reminders and waits for approval; nothing is sent automatically. Approved
        messages go only to DEMO_OWNER_PHONE
- [x] Alembic migrations run before each backend deploy
- [x] Two Vercel projects, frontend/ and backend/ (decision 35; steps in docs/DEPLOY.md); CORS limited to the frontend URL;
      NEXT_PUBLIC_API_URL points to the backend URL
- [x] Production smoke test with Playwright MCP: demo login, dashboard, create an order,
      due page, WhatsApp preview, bill print view — screenshots saved
- [x] Migration 0004: remove the authenticated role's direct access to the business tables
      (approved and applied to gold-due-dev on 2026-12-16)
- [x] Security check: RLS on all tables, no secrets in repo, security headers set
- [ ] LATER (skipped for now, 2026-12-16): Sentry (free tier) error tracking on backend and frontend; alerts to my email;
      no personal data sent
- [x] README badges and numbers: CI status, test count, parity tests, eval score
      (CI badge; 525 tests incl. the golden weight tests; eval tables in the Evals section)
- [ ] LATER (skipped for now, 2026-12-16): Uptime monitor on the live demo URL with email alerts
- [x] Portfolio README: live demo link, short description, architecture diagram
      (Mermaid), tech stack, screenshot gallery, how to run locally, what I learned
- [ ] Pre-public checklist (before the squash below):
      - STOP and remind me to save a private copy of docs/known-issues-v1.md.
        Wait until I confirm that I have it
      - Remove docs/known-issues-v1.md and confirm the history squash removes it
        from git history
      - Reword the other hints about v1's gaps (README.md, docs/decisions.md, this plan)
- [ ] LATER (at the very end of the project): Git history squashed into a fresh history and repo made public — ONLY after
      I approve
Done when: the live demo link works from a fresh browser and I sign off.

## Phase 10 — Agentic AI upgrades
Design principle: use the simplest design that works. ONE tool-calling agent where
requests are open-ended (chat/voice); a deterministic LangGraph WORKFLOW where the steps
are fixed (morning run). No router, no multi-agent in the main build.

- [x] FIRST: choose the LLM provider with a small comparison test, Gemini vs Groq. The result
      goes into docs/decisions.md. The provider stays configurable (LLM_PROVIDER, LLM_MODEL)
- [x] Shared tool layer: search_customer, get_customer_dues, get_order, list_orders
      (status/date filters), get_daily_summary, create_order_draft — typed, wrapping
      existing services, with unit tests
- [x] Shared tool layer additions: get_loss_report (wastage/finished-weight gaps per
      order, employee and model vs normal ranges — plain Python statistics, tested)
- [~] Voice input: push-to-talk mic in the chat box (browser recording) →
      (built; the provider comparison waits for the 20 recordings, decision 48)
      speech-to-text → editable transcript shown to the owner → then the agent runs.
      Compare 2–3 speech-to-text providers on ~20 recorded Tamil/Tanglish samples
      (accuracy on names, numbers, grams, karat terms) and pick the best; save the
      comparison for the README
- [x] Shop Assistant (ONE agent, text + voice): a single tool-calling agent with all
      tools (ledger tools, order tools, get_loss_report). It handles both:
      - Questions: answers with exact numbers from tools and shows the source records;
        can answer loss questions using get_loss_report
      - New orders: Tanglish text or transcript → validated OrderDraft (Pydantic); finds
        the customer; asks about missing details; pre-fills the existing order form;
        owner clicks Save (no auto-save); 916 = 22K; relative dates in Asia/Kolkata
- [x] Morning Shop Workflow (LangGraph workflow, NOT an agent): three parallel steps —
      - Summary: Python computes received/delivered/pending/dues → LLM writes 3 short lines
      - Loss check: Python flags unusual wastage → LLM explains in simple words
      - Reminders: Python finds overdue dues → LLM drafts polite Tanglish messages

      The AI never computes numbers. Merge into one morning report → owner approval
      screen (interrupt) → reminders sent only after approval. Postgres checkpointer.
      Built and tested locally first; then its GitHub Actions trigger is connected (the
      Phase 9 steps are re-run for v2.1).
      Replaces the old automatic due-reminders job.
- [x] LangSmith tracing on the agent and the workflow (@traceable for non-LangChain code)
- [~] LangSmith evals: ~40 ledger questions, ~30 Tanglish orders (text) + ~20 voice
      (sets and scripts built, run locally and in LangSmith on 2026-12-24; the voice samples
      wait for the 20 recordings)
      samples, ~15 reminder drafts, ~15 loss-checker cases; code checks for numbers and
      fields, LLM judge for tone and explanations; results table + screenshots saved for
      the README
- [x] Guardrails: one total daily cost cap across ALL sessions (demo + admin), rate limits, demo-mode rules, activity_logs entries
- [x] New env vars added to .env.example: LLM_PROVIDER, LLM_MODEL, GOOGLE_API_KEY and/or
      GROQ_API_KEY, LANGSMITH_TRACING, LANGSMITH_API_KEY, LANGSMITH_PROJECT,
      AI_DAILY_BUDGET_USD
- [x] Portfolio hero flow (2-min video script in docs/): voice note → order draft →
      confirm → bill → next morning report with loss alert → approve reminder → sent
Done when: all v2.1 features work end to end, evals pass at an agreed score, and I sign off.

### After Phase 8 (v2.2)
- [x] MCP server (read-only tools incl. get_loss_report) usable from Claude Desktop, with
      setup steps in README
- [x] Optional experiment (last): build a supervisor multi-agent version of the morning
      run and compare it with the workflow in LangSmith (accuracy, latency, cost);
      write the result and the design reasoning in the README
      (2026-12-24, evals/supervisor_morning.py, decision 53: same accuracy, 3-5x slower,
      about 1.6x the tokens; the workflow stays)
