# Migration Plan — Next.js API + Prisma → FastAPI (Python)

Status legend: [ ] todo  [x] done. Update this file at the end of each phase.

Run order: Phases 1 → 7, then 10, then 8, then 9. The UI redesign comes after the AI
features so the chat and approval screens get the new design too.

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
- [ ] JWT verification dependency (Supabase JWKS), 401 on missing/invalid token
- [ ] POST /auth/request-otp and /auth/verify-otp ported (10-min expiry, single use,
      3 wrong attempts = locked, code mailed to ADMIN_2FA_EMAIL via Resend)
- [ ] Server-side 2FA: after verify-otp, record the token's session_id as verified
      (new table two_factor_sessions — ASK before creating); every protected endpoint
      requires a verified session
- [ ] frontend/lib/api.ts: fetch wrapper with NEXT_PUBLIC_API_URL + Bearer token
- [ ] Login page switched to the new flow (no second password sign-in), same look
- [ ] CORS limited to the frontend URL
Done when: login works end to end and an API call without 2FA is rejected.

## Phase 3 — Masters
- [ ] Customers (incl. by-code, by-phone, customer orders), models, employees,
      rates (+bulk), expense types, expenses
- [ ] Tests for each router; frontend master screens switched to Python
Done when: all master screens work on the Python API.

## Phase 4 — Orders lifecycle
- [ ] Create/bulk-submit, next-token, check-bill, bill-group, edit, add-weight, assign
- [ ] Processing, confirm-processing, complete, complete-batch, completed-status
- [ ] Deliver, deliver-batch, history
- [ ] Tests compare totals/balances with the current Prisma logic
- [ ] Multi-instance safety for bills (APPROVED — additive, existing data unchanged; any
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
- [ ] Fix both multi-item bugs in docs/known-issues-original-app.md (add-weight on a
      non-primary item, deleting the primary item), with tests that show the old wrong
      result and the new correct one
- [ ] All 7 order tabs + edit-orders switched
Done when: a full order goes receiving → delivered with identical numbers.

## Phase 5 — Due, payments, reports, dashboard
- [ ] Due payment, due logic (primary row rule), customer totalDue updates
- [ ] Every totalDue change (payment, add-weight, order delete) locks the customer row first,
      so two instances cannot overwrite each other (APPROVED, with the Phase 4 item)
- [ ] Reports: due, due-detail, due-payments, delivery, receiving-pending, general
- [ ] Dashboard due-trend
- [ ] Golden test: every customer's due in Python = current app value
Done when: due numbers match the old app exactly.

## Phase 6 — WhatsApp, gold rate, scheduler
- [ ] WhatsApp: single alert, bulk alert with preview, delivery message, due update
      (Tanglish, grouped by bill, max 10 bills) — sandbox, demo data, my number only
- [ ] Gold rate: live (spot × USD-INR × 1.20), auto-update, history
- [ ] APScheduler job for automatic due reminders (off by default, config flag)
Done when: test messages arrive on my number only.

## Phase 7 — Cleanup + go-live readiness
- [ ] Remove frontend/app/api/*, Prisma, Zod and unused npm packages
- [ ] Dockerfile + Render/Railway config for backend; NEW Vercel project for frontend
- [ ] Full side-by-side check: old app vs new app on the same data
- [ ] Cut-over plan written (and NOT executed without my approval)
Done when: I sign off.

## Phase 8 — Modern UI redesign
- [ ] Design direction proposed in Figma — I approve
- [ ] Design system and shared components
- [ ] App shell, login + 2FA, dashboard
- [ ] Orders (all 7 tabs), edit orders, due, expense, reports
- [ ] Masters and bill/print views
- [ ] Responsive and accessibility check, screenshot gallery in docs/screenshots/
      for the portfolio README
Done when: every screen is redesigned, all flows still work, and I sign off.

## Phase 9 — Deployment (portfolio)
- [ ] Demo seed ported to Python (backend/scripts/seed_demo.py), since Prisma is gone;
      it refuses to run on any DB other than gold-due-dev
- [ ] Demo mode: "Try the demo" button on login → logs into a demo account; 2FA skipped
      ONLY for that account; WhatsApp/email sending blocked for demo users (preview
      only); a visible "Demo mode" banner; rate limiting on auth and demo endpoints.
      My admin account keeps full 2FA.
- [ ] Protected job endpoints: /jobs/reset-demo, /jobs/morning-agent, /health
- [ ] GitHub Actions:
      - ci.yml: ruff + pytest (backend), lint + build (frontend) on every push/PR
      - keepalive: weekly call to /health so Supabase never pauses
      - reset-demo: nightly call to /jobs/reset-demo (re-seeds demo data)
      - morning-agent: daily, starts the Phase 10 morning agent. It drafts the due
        reminders and waits for approval; nothing is sent automatically. Approved
        messages go only to DEMO_OWNER_PHONE
- [ ] Alembic migrations run before each backend deploy
- [ ] Vercel setup for frontend + backend; CORS limited to the frontend URL;
      NEXT_PUBLIC_API_URL points to the backend URL
- [ ] Production smoke test with Playwright MCP: demo login, dashboard, create an order,
      due page, WhatsApp preview, bill print view — screenshots saved
- [ ] Security check: RLS on all tables, no secrets in repo, security headers set
- [ ] Portfolio README: live demo link, short description, architecture diagram
      (Mermaid), tech stack, screenshot gallery, how to run locally, what I learned
- [ ] Git history squashed into a fresh history and repo made public — ONLY after
      I approve
Done when: the live demo link works from a fresh browser and I sign off.

## Phase 10 — Agentic AI upgrades
- [ ] Shared tool layer: search_customer, get_customer_dues, get_order, list_orders
      (status/date filters), get_daily_summary, create_order_draft — typed, wrapping
      existing services, with unit tests
- [ ] MCP server (read-only tools) usable from Claude Desktop, with setup steps in README
- [ ] Ask-the-Ledger: chat panel; answers questions like "How much gold is due from
      Ramesh?" using the tools; shows which records the answer came from
- [ ] Chat → order: Tanglish text → validated OrderDraft (Pydantic); finds the customer;
      asks about missing details; pre-fills the existing order form; the owner clicks
      Save (no auto-save). Handles terms like 916 = 22K and "friday" relative to today
      (Asia/Kolkata)
- [ ] Morning agent (LangGraph): daily shop summary + overdue due reminders drafted in
      polite Tanglish; pauses for owner approval (interrupt) on an approval screen;
      sends only after approval; uses a Postgres checkpointer (serverless). Built and
      tested locally here; the GitHub Actions trigger is connected in Phase 9
- [ ] LangSmith tracing on all agents (@traceable for non-LangChain code)
- [ ] LangSmith evals: ~40 ledger questions, ~30 Tanglish orders, ~15 reminder drafts;
      code checks for numbers/fields, LLM judge for tone; results table + screenshots
      saved for the README
- [ ] Guardrails: daily cost cap, rate limits, demo-mode rules, activity_logs entries
- [ ] New env vars added to .env.example: ANTHROPIC_API_KEY, LANGSMITH_TRACING,
      LANGSMITH_API_KEY, LANGSMITH_PROJECT, AI_DAILY_BUDGET_USD
Done when: all four items (Ask-the-Ledger, Chat → order, Morning agent, MCP server) work end to end, evals pass at an agreed score, and I sign off.
