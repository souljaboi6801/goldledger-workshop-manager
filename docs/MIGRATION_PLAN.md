# Migration Plan — Next.js API + Prisma → FastAPI (Python)

Status legend: [ ] todo  [x] done. Update this file at the end of each phase.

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
- [ ] Stamp gold-due-dev with the baseline (creates the alembic_version table — needs approval)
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
- [ ] All 7 order tabs + edit-orders switched
Done when: a full order goes receiving → delivered with identical numbers.

## Phase 5 — Due, payments, reports, dashboard
- [ ] Due payment, due logic (primary row rule), customer totalDue updates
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
- [ ] Protected job endpoints: /jobs/reset-demo, /jobs/due-reminders, /health
- [ ] GitHub Actions:
      - ci.yml: ruff + pytest (backend), lint + build (frontend) on every push/PR
      - keepalive: weekly call to /health so Supabase never pauses
      - reset-demo: nightly call to /jobs/reset-demo (re-seeds demo data)
      - due-reminders: daily, sends only to DEMO_OWNER_PHONE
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
