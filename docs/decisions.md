# Decision log

One entry per decision: Date · Decision · Options considered · Why · Trade-offs.
New decisions are added at the end of every phase. An old entry is never rewritten: if a
decision changes, add a new entry that says which one it replaces.

## 1. FastAPI + SQLAlchemy backend
- **Date:** 2026-12-15
- **Decision:** Move the backend from Next.js API routes + Prisma to Python: FastAPI,
  Pydantic v2, SQLAlchemy 2.0, psycopg 3, Alembic.
- **Options considered:** keep Next.js + Prisma; Django; FastAPI + SQLAlchemy.
- **Why:** typed requests and responses, `Decimal` for the weight and due maths, and the same
  language as the AI features planned for Phase 10.
- **Trade-offs:** two languages and two deployments instead of one. Things Prisma did silently
  (cuid ids, `updatedAt`) must be done in Python.

## 2. React frontend kept
- **Date:** 2026-12-15
- **Decision:** Keep the Next.js/React screens. Only their API calls change, and the JSON shapes
  stay the same.
- **Options considered:** rewrite the frontend; redesign it during the rebuild; keep it.
- **Why:** one thing changes at a time, so a wrong number can only come from the backend. Each
  module is switched only after its backend tests pass.
- **Trade-offs:** the API inherits the old response shapes, and the UI redesign waits for Phase 8.

## 3. Vercel for frontend and backend
- **Date:** 2026-12-15
- **Decision:** Host both on Vercel (Hobby plan), with the Python runtime for FastAPI.
- **Options considered:** Docker on Render or Railway for the backend; Vercel for both.
- **Why:** one platform, no Dockerfile, and no cost for a portfolio demo.
- **Trade-offs:** serverless, so no in-process scheduler: scheduled work runs as GitHub Actions
  cron jobs that call protected endpoints. Several instances can run at once (see 8), and the API
  must use the transaction pooler.

## 4. Demo data only
- **Date:** 2026-12-15
- **Decision:** No client data anywhere in this project. The database holds generated data only.
- **Options considered:** copy the live data; anonymise a copy; generate data.
- **Why:** the project will be public. Generated data cannot leak a real customer, and it can be
  reset at any time.
- **Trade-offs:** odd cases that exist only in real data may not show up, so edge cases must be
  written as tests.

## 5. Server-side 2FA
- **Date:** 2026-12-16
- **Decision:** After the emailed code is verified, the backend records the login's `session_id` in
  `two_factor_sessions`. Protected endpoints reject any session that is not recorded.
- **Options considered:** keep the browser-only check of v1; enforce it in the API.
- **Why:** Supabase issues a valid token as soon as the password is right. If only the browser
  checks the code, the password alone is enough to use the API.
- **Trade-offs:** one extra table and one extra lookup per request. Screens still on the old
  Next.js routes are not covered until they move to Python (Phases 3–6).

## 6. RLS + sign-up lockdown
- **Date:** 2026-12-15
- **Decision:** Row Level Security on every table, no access for the `anon` role, and no API access
  at all to the login and system tables. Public sign-up is switched off in Supabase Auth.
- **Options considered:** rely on the backend alone; RLS as a second layer.
- **Why:** Supabase's Data API is reachable with the public key, so the tables need their own
  protection.
- **Trade-offs:** the backend connects as `postgres`, which bypasses RLS, so RLS does not protect
  against backend mistakes.
- **Status (checked 2026-12-16):** RLS is on for all tables, and public sign-up is off on
  gold-due-dev. Migration `0004` (applied 2026-12-16) removed the `authenticated` role's direct
  access and its policies, so only the backend can reach the tables.

## 7. Alembic baseline
- **Date:** 2026-12-15
- **Decision:** Migration `0001` describes the schema exactly as Prisma created it. The existing
  database was stamped with it, not upgraded. New changes start at `0002` and only add.
- **Options considered:** recreate the database from new models; baseline the existing schema.
- **Why:** nothing existing is touched, and autogenerate showing zero differences proves that the
  models match the database. An empty database can still be built from the migrations.
- **Trade-offs:** old naming quirks stay (the camelCase `LoginOtp` table, double precision weights).

## 8. Primary-row rule that is safe with several instances
- **Date:** 2026-12-15
- **Decision:** A bill's due stays on its primary row (lowest id). One helper picks that row, a bill's
  items are created in one transaction, no rows join a bill later, and completing a batch locks the
  bill and the customer. To be built in Phase 4.
- **Options considered:** a separate bills table; order by creation time; keep lowest id and
  guarantee that a bill's set of rows never grows.
- **Why:** the primary row does not have to be the first one created, only the same one on every
  read. This needs no change to existing tables or data.
- **Trade-offs:** the due still lives on an order row, not on a real bill record, so every service
  must use the helper. Locks make simultaneous saves on one bill wait for each other.

## 9. Single tool-calling agent + LangGraph workflow
- **Date:** 2026-12-16
- **Decision:** One tool-calling agent for open-ended requests (chat and voice), and a fixed
  LangGraph workflow for the morning run. Not multi-agent.
- **Options considered:** a router with several agents; a supervisor multi-agent system; one agent
  plus one workflow.
- **Why:** the simplest design that works. The morning steps are always the same, so no model needs
  to choose them. Python computes every number; the AI only calls tools and writes text.
- **Trade-offs:** one agent carries all tools, so tool descriptions and evals matter more. A
  supervisor version may be built last, only to compare.

## 10. LLM provider: Gemini 3.5 Flash-Lite, with GPT-OSS 120B on Groq as fallback
- **Date:** opened 2026-12-16, decided 2026-12-17
- **Decision:** the Shop Assistant uses Gemini 3.5 Flash-Lite. If it fails twice, the same request goes
  to GPT-OSS 120B on Groq once. Both on free plans.
- **Options considered:** Gemini 3.5 Flash-Lite, Gemini 3.1 Flash-Lite, Gemini 3.8 Flash (20 free
  requests a day, too few), GPT-OSS 120B and Qwen 3.8 27B on Groq (wrong tool names, a draft without a
  customer). Same questions, tools and instructions for each, on a throwaway copy of the demo shop
  (`backend/evals/compare_llms.py`). Order cases with the guards of decision 46:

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
- **Why:** Gemini 3.5 Flash-Lite passed the most cases in the last run, never kept a wrong value and
  answers in about 1.5 seconds. GPT-OSS is as careful and passed more cases in run 1, but its free
  limit of 100 requests a day only fits a fallback. Gemini 3.1 Flash-Lite was slowest and weakest.
- **Trade-offs:** about a third of the orders still end with a question that a perfect model would not
  need, mostly because the model left out a value that was said. That costs the owner one more
  message, never a wrong order. GPT-OSS was not rerun on the final guards; finish it with
  `uv run --group evals python -m evals.compare_llms groq:openai/gpt-oss-120b`. `LLM_PROVIDER` and
  `LLM_MODEL` keep the choice open.

## 11. LangSmith for tracing and evals
- **Date:** 2026-12-16
- **Decision:** Use LangSmith to trace the agent and the workflow and to run the evals.
- **Options considered:** own logging plus pytest only; LangSmith.
- **Why:** it fits LangGraph directly, and keeps traces and eval results in one place.
- **Trade-offs:** another outside service that receives prompts and tool results. Acceptable because
  the data is generated. Traces are sampled in production to limit cost.

## 12. Public demo with a two-entry login page
- **Date:** 2026-12-16
- **Decision:** "Try the live demo" is the main action: one click, no sign-up, no code. Admin login
  (email + 2FA) sits below it.
- **Options considered:** publish demo credentials; let visitors sign up; a one-click demo session.
- **Why:** recruiters will not create an account. A separate demo user keeps admin security
  unchanged.
- **Trade-offs:** an open door that needs its own limits: short sessions, rate limits per session and
  per IP, one total daily AI cost cap, preview-only messages and a nightly reset. Visitors share the
  same data until the reset.

## 13. Project framing
- **Date:** 2026-12-16
- **Decision:** Presented as my own project (v1 → v2 rebuild), not a migration. The real client is
  kept private, and the demo uses fictional data. Milestones are numbered v2.0, v2.1 and v2.2.
- **Options considered:** present it as a backend migration; present it as a new app with no
  history; present it as a rebuild of my own v1.
- **Why:** it is the true story: I built v1 for a real workshop, learned where it was weak, and
  rebuilt it with a tested backend and proper security.
- **Trade-offs:** v1 cannot be shown, so what I say about it cannot be checked by a reader. The
  README must stay honest and must not point to the shop or to open weaknesses in v1.

## 14. Same JSON as before, checked against the old queries
- **Date:** 2026-12-16
- **Decision:** The Python API returns the same JSON as the old routes (camelCase, same dates). This
  was checked by running the old Prisma read queries and the new endpoints on the same demo data.
- **Options considered:** tests with made-up data only; a comparison on the demo data as well.
- **Why:** the comparison found a date error that the tests had missed.
- **Trade-offs:** it was a one-off check of reads, not part of the test suite. Rows with equal
  timestamps had no fixed order before; now they do.

## 15. Clearer errors than v1 for master data
- **Date:** 2026-12-16
- **Decision:** Missing records return 404 and duplicates return 409 with a readable message. A blank
  phone is stored as "no phone", also when editing.
- **Options considered:** copy v1's error behaviour exactly; fix it while rebuilding.
- **Why:** v1 returned raw database errors, and a customer without a phone could not be edited.
- **Trade-offs:** small, deliberate differences from v1. Calculations are not affected.

## 16. Customer numbers are given out under a database lock
- **Date:** 2026-12-16
- **Decision:** The next customer number is read and saved under a Postgres advisory transaction lock.
- **Options considered:** retry on a duplicate, as v1 did; a database sequence; a lock.
- **Why:** it is safe with several server instances, works with the transaction pooler and needs no
  schema change.
- **Trade-offs:** customers are created one at a time, which is no problem at this size.

## 17. Order flows are checked against recordings of v1
- **Date:** 2026-12-16
- **Decision:** 49 order flows were played through v1's own API routes on a local database and the
  results saved as a test fixture. Python must end with the same dues, weights and payments.
- **Options considered:** copy the formulas into the tests; compare by hand; record v1 itself.
- **Why:** a copied formula repeats a reading mistake, a recording does not. It also keeps working
  after the old routes are deleted in Phase 7.
- **Trade-offs:** the recording cannot be extended once v1's routes are gone. Where v1 is known to be
  wrong, the test holds the correct numbers instead.

## 18. One module owns the bill rules, under row locks
- **Date:** 2026-12-16
- **Decision:** `app/services/bills.py` makes every change to a bill's due. It locks the bill's rows
  first and the customer second, in one transaction. An item that has already moved on is refused
  with a 409.
- **Options considered:** v1's separate read and write steps; a version number on each row; locks.
- **Why:** two requests at once could count a due twice or lose one. Locks need no schema change.
- **Trade-offs:** requests for the same customer wait for each other for a moment. The tests run
  real parallel requests, and they fail when the locks are taken out.

## 19. Order endpoints do not send WhatsApp messages until Phase 6
- **Date:** 2026-12-16
- **Decision:** Orders are saved as before, but the API answers `whatsapp: "none"`.
- **Options considered:** port the sending now; leave it to the WhatsApp phase.
- **Why:** demo phone numbers are made up and could belong to real people, so sending has to wait for
  the rule that only my own number receives messages.
- **Trade-offs:** no order confirmations until Phase 6.

## 20. Added gold lowers the bill's balance when the shop owes
- **Date:** 2026-12-16
- **Decision:** If the customer owed gold, added weight is a payment linked to the bill, as in v1. If
  the shop owes, the bill's balance is lowered instead and the payment record is not linked.
- **Options considered:** negative payments; changing the due formula; lowering the balance.
- **Why:** a linked payment always moves a due towards zero, which is wrong when the shop owes. The
  due formula stays as it is, and the printed bill adds up (gold used minus gold given).
- **Trade-offs:** the added gold shows in the customer's payments, not in that bill's own history.

## 21. The bill decides the direction of a payment
- **Date:** 2026-12-16
- **Decision:** If the customer owes on the chosen bill, a payment is gold coming in. If the shop owes,
  it is gold going out: never more than the shop owes on the bill, nor more than it owes the
  customer in total (if it owes them in total). The bill and the total change together.
- **Options considered:** v1's rule (the customer's total decides); the chosen bill decides.
- **Why:** v1's rule could leave a customer's total and their bills disagreeing.
- **Trade-offs:** a customer with dues both ways settles each bill separately. Gold returned on an
  overpaid bill is stored as a negative payment, so that the bill's own history adds up.

## 22. One due rule for the bill, the reports and the dashboard
- **Date:** 2026-12-16
- **Decision:** Every due comes from `live_due` in Python. A test checks on the demo data that each
  customer's stored total equals the sum of their bills.
- **Options considered:** copy each v1 report as it was; use one rule.
- **Why:** v1 had three versions of the calculation, and two were wrong when the shop owed gold.
- **Trade-offs:** 12 bills of the demo data show a different, correct balance in the Due report.

## 23. A due is always shown with its direction, from one place
- **Date:** 2026-12-16
- **Decision:** Every screen uses `frontend/lib/order-due.ts` for a bill's due, its history and the
  payment form, and shows who owes next to the grams. After any save, all screens load fresh data.
- **Options considered:** fix each screen; one shared rule.
- **Why:** the Due report, the bill and the Due tab each had their own version. For an overpaid bill
  they showed three different answers from the same, correct data.
- **Trade-offs:** after a save the open screen loads its data again. The tests need Node.js to run
  the screen rules on real API answers (`backend/tests/test_due_screens.py`).

## 24. New measurements always recalculate the given weight
- **Date:** 2026-12-16
- **Decision:** In the Receiving form, changing touch, fineness, type or purity recalculates the
  weight, also if a weight was typed before. A weight typed afterwards is kept.
- **Options considered:** keep v1's behaviour; always recalculate; lock the weight field.
- **Why:** v1 could save the weight of an old touch, which makes the due of the bill wrong.
- **Trade-offs:** whoever types a weight must do it after the measurements. Edit Orders is unchanged.

## 25. WhatsApp messages go only to numbers on an allow list
- **Date:** 2026-12-16
- **Decision:** The server sends only to `WHATSAPP_ALLOWED_NUMBERS`, and only from the Twilio sandbox.
  If the setting is empty, nobody receives anything. The screens say when a message was not sent.
- **Options considered:** trust the demo data; send everything to my number; an allow list.
- **Why:** demo phone numbers are made up and could belong to real people. One check in the one place
  that sends covers every screen, and later the AI workflow. This replaces decision 19.
- **Trade-offs:** other demo customers never get a message. "Sent" means that Twilio accepted it, not
  that it arrived.

## 26. Message texts stay as in v1, except where they were wrong
- **Date:** 2026-12-16
- **Decision:** 17 texts recorded from v1's own code must match exactly. Changed on purpose: gold handed
  back by the shop is called a return; "everything is clear" needs a total of zero; the delivery
  message counts earlier payments; a due update lists at most 10 other bills.
- **Options considered:** copy every text; rewrite them; copy and correct.
- **Why:** customers know the texts, but a wrong due in a message is worse than a changed line.
- **Trade-offs:** a message over 1600 characters (a bill with about ten items) is not sent, because
  WhatsApp refuses it. The screen says so.

## 27. A new source for the gold price, and no guessed exchange rate
- **Date:** 2026-12-16
- **Decision:** The world price comes from gold-api.com. If the price or the USD-INR rate is missing,
  nothing is saved; the Gold Rates page shows the last saved rate, with a note.
- **Options considered:** keep metals.live; goldapi.io with a key; gold-api.com without a key.
- **Why:** metals.live, used by v1, did not answer. v1 also used a fixed 83.5 when the exchange rate
  failed, which can save a wrong price without anyone noticing.
- **Trade-offs:** two free services without any guarantee. The formula (x 1.20) is still an estimate.

## 28. Zod stays for the forms
- **Date:** 2026-12-16
- **Decision:** Zod is gone together with the old API, but nine screens still use it to check a form
  before saving.
- **Options considered:** rewrite the checks with React Hook Form's own rules; keep Zod for forms.
- **Why:** the forms work, and the Phase 8 redesign uses shadcn forms, which fit Zod.
- **Trade-offs:** a rule can exist twice, in the form and in Pydantic. The server always decides.

## 29. v1's API was removed after a last comparison
- **Date:** 2026-12-16
- **Decision:** The old API, Prisma and all scripts that used it are deleted. They stay in git history
  (commit `d6f4b1f`).
- **Options considered:** keep the old code for reference; delete it.
- **Why:** the old routes did not check the second login step, so they must not go public. Before the
  removal, 370 read requests ran through both APIs on the same copy of the demo data: 331 equal, 36
  with the same data in another order, 3 different because of a known v1 bug (Due report). Writes are
  covered by flows and messages recorded from v1 (`backend/tests/fixtures`).
- **Trade-offs:** the demo data cannot be generated again until the seed is ported in Phase 9.

## 30. Next.js 16.5.2 instead of 16.2.6
- **Date:** 2026-12-16
- **Decision:** Next.js was updated within version 16, with the other packages `npm audit` named.
- **Options considered:** wait for Phase 9; update now.
- **Why:** 16.2.6 has known holes, including remote code execution and a way around the login redirect.
- **Trade-offs:** none seen: the build and every screen were checked afterwards.

## 31. Emerald and gold, with one meaning per colour
- **Date:** 2026-12-16
- **Decision:** The new design has an emerald frame, a white work area and one typeface (Anek
  Tamil). Gold marks gold weights and what customers owe, sapphire what the shop owes, red only
  mistakes and deleting.
- **Options considered:** a pink frame, after the paper jewellers wrap gold in; the old blue;
  emerald.
- **Why:** pink was tried in Figma and felt less professional. Anek Tamil draws Tamil, English and
  numbers in one style.
- **Trade-offs:** screens not redesigned yet only take the new colours, so until the end of Phase 8
  they still show dues in red.

## 32. Tables turn into cards when space is tight
- **Date:** 2026-12-16
- **Decision:** Every order list is one table. Related facts share a cell (bill and token, customer
  and area, date and time). When the list's own space is too narrow, each row becomes a card.
  While printing, the rest of the screen is taken out of the layout, not only hidden.
- **Options considered:** keep up to 17 columns and scroll sideways; build a separate phone list.
- **Why:** 17 columns are too wide for a laptop at a readable size. One table means one
  place to change. A hidden long form printed blank pages after the bill.
- **Trade-offs:** rows are a little taller than before.

## 33. Long lists scroll inside their own panel
- **Date:** 2026-12-16
- **Decision:** A list is never taller than the window. It scrolls in its own box with the headings
  in view. The Edit Orders form is split into named parts, with Save always in reach.
- **Options considered:** pages of 20 rows; letting the whole page grow.
- **Why:** with many orders the page became very long, and search or Print was far away.
- **Trade-offs:** on a phone there are two things to scroll, the list and the page.

## 34. A bill always looks like paper, and risky clicks ask first
- **Date:** 2026-12-16
- **Decision:** The bill keeps its light colours in dark mode and has tighter spacing in print.
  Every delete on the Master pages asks first, and a WhatsApp reminder always shows a preview.
- **Options considered:** a dark bill on screen; deleting at once with an undo.
- **Why:** what you see on screen is what prints, and most bills now fit on one page. A wrong
  click could remove an employee or send a message to a customer.
- **Trade-offs:** one more click for each delete or reminder.

## 35. Two Vercel projects, not one
- **Date:** 2026-12-16
- **Decision:** The frontend and the backend are separate Vercel projects from the same repository,
  with the root folders `frontend/` and `backend/`.
- **Options considered:** one project with Vercel Services, which puts the API under `/api`.
- **Why:** Services is still in beta, and the demo link has to work every time.
- **Trade-offs:** two addresses, so CORS and the API URL must be set correctly, and the two deploys
  can finish at different times.

## 36. Tests never depend on the shared demo database
- **Date:** 2026-12-16
- **Decision:** The weight test saves its own bills in a throwaway Postgres and compares them with
  weights recorded from v1. Only connection and schema checks still read gold-due-dev.
- **Options considered:** keep checking the rows in gold-due-dev; reset the database before testing.
- **Why:** one bill saved by hand, before the form was fixed, made the test fail for days.
- **Trade-offs:** a wrong weight that someone saves in the demo database is no longer noticed.

## 37. Demo visitors get a pass from our API, not a shared login
- **Date:** 2026-12-16
- **Decision:** "Try the live demo" returns a random pass that works for 3 hours. Only its hash is
  stored, in `demo_sessions`. It works only while the database is gold-due-dev, and
  `DEMO_ENABLED=false` switches it off. A demo visitor can never send a message.
- **Options considered:** one demo user in Supabase that the server signs in (the first plan).
- **Why:** with a shared Supabase user, each visitor holds a real login for it, so one visitor
  could change its password or sign everybody else out. A pass can do nothing outside our API, and
  there is no demo password to keep.
- **Trade-offs:** the API now accepts two kinds of token. Visitors share the same demo data, so they
  can see each other's changes until the nightly reset.

## 38. Attempts are counted in Postgres
- **Date:** 2026-12-16
- **Decision:** New demo visits (10 an hour per address, 500 a day in total), changes in one visit
  (200 an hour), login codes (6 per 15 minutes) and code checks (15 per 15 minutes) are counted in
  `rate_limits`. Addresses are stored only as a keyed hash, for about two days.
- **Options considered:** counting in memory; a Redis service.
- **Why:** several server instances run at once and do not share memory, and Postgres is already
  there.
- **Trade-offs:** one more small write for each counted request. People behind one shared address
  also share its limit.

## 39. GitHub resets the demo every night
- **Date:** 2026-12-16
- **Decision:** A GitHub Actions job calls `POST /jobs/reset-demo` at 2:17 am Indian time with a
  shared secret (`CRON_SECRET`, at least 32 characters). Without the secret the endpoint is closed,
  and it refuses every database except gold-due-dev. An admin login cannot start it.
- **Options considered:** Vercel's own schedules; a database job in Supabase.
- **Why:** the reset is one transaction, so it happens fully or not at all and can be repeated. The
  backend does the work, so GitHub never gets a database password.
- **Trade-offs:** GitHub can start a job late, and in a public repository it stops schedules after
  60 days without activity. Everything in the shop tables goes, also what the admin added.

## 40. The browser runs only our own scripts
- **Date:** 2026-12-16
- **Decision:** Every page gets a Content-Security-Policy with a new random nonce. Scripts without it
  do not run, pages can talk only to our API and Supabase, and no other site can show the app in a
  frame. API answers are never cached.
- **Options considered:** a fixed policy that allows inline scripts; no policy.
- **Why:** the login and the demo pass are in cookies that scripts can read, and the app shows text
  that visitors typed. React already escapes that text; this is the second lock.
- **Trade-offs:** every page is rendered for each visit. Inline styles stay allowed, because charts
  and pop-ups need them. Zod runs in its slower mode, which forms do not notice. A new outside
  service must be added in `frontend/lib/csp.ts`, and the microphone in `next.config.ts` (v2.1).

## 41. Migrations run inside the deploy, next to the database
- **Date:** 2026-12-16
- **Decision:** Vercel runs the Alembic migrations before each production deploy of the backend, only
  on gold-due-dev. Both projects run in Dublin, because the database is in Ireland.
- **Options considered:** migrating by hand; a GitHub job; servers in India, nearer to the visitors.
- **Why:** new code never meets an old database, and a failed migration keeps the old version online.
  One page makes several database calls, so the distance to the database counts more than the
  distance to the visitor.
- **Trade-offs:** for a moment the old version runs on the new tables, so migrations may only add
  things. A push goes online even if the GitHub checks are still running.

## 42. The bill shows the customer's real total
- **Date:** 2026-12-16
- **Decision:** "Total Due" on a bill is everything the customer owes today, and "Previous Due" is that
  total without this bill. In v1 the previous due was never saved, so every bill showed 0.
- **Options considered:** save the previous due when the order is created.
- **Why:** a saved number would be wrong as soon as another bill is paid. The customer's total is
  already correct and tested, and no database change is needed.
- **Trade-offs:** an old bill printed again shows today's total, not the one of its first print.

## 43. The AI gets finished answers from typed tools
- **Date:** 2026-12-16
- **Decision:** the AI can only call Python functions in `backend/app/ai`. They return weights as text
  with 3 decimals, every due with the words for who owes, and never a phone number. They cannot save.
- **Options considered:** let the model write SQL; give it the same JSON as the screens.
- **Why:** the model has nothing to calculate, round or misread. A plain "-19.81" was already read the
  wrong way round once, by a person. What the model never sees, it cannot repeat.
- **Trade-offs:** a question that no tool covers cannot be answered until a tool is added.

## 44. Unusual gold loss is found with a box plot rule
- **Date:** 2026-12-16
- **Decision:** loss is the wastage as a share of the gold used, for each finished bill. A bill is
  unusual outside Q1 - 1.5 x IQR to Q3 + 1.5 x IQR, compared with bills of the same model if there
  are at least 8, otherwise with all bills. With fewer than 8 bills nothing is marked.
- **Options considered:** a fixed limit such as 8%; average and standard deviation.
- **Why:** nobody has to choose a limit, and one very bad bill cannot widen the normal range.
- **Trade-offs:** "unusual" is not "wrong"; a person has to look. A bill shared by several workers is
  checked, but counted for none of them, because its items are weighed together.

## 45. Orders remember when they were finished and delivered
- **Date:** 2026-12-17
- **Decision:** two new columns in `orders`, `completed_at` and `delivered_at`, set by the server when
  an item is finished or handed over. Rework sets no date. Orders from before stay empty.
- **Options considered:** use `updated_at`; write the dates to the activity log.
- **Why:** the morning report needs "finished yesterday". `updated_at` also changes with every later
  edit, and reading dates back out of a log is slow and fragile.
- **Trade-offs:** old bills count for what is a usual loss, but belong to no day. The demo bills moved
  closer together, so that three were finished and three picked up the day before each reset, one
  of them with an unusually high loss.

## 46. Python checks every value of an order draft against the user's words
- **Date:** 2026-12-17
- **Decision:** `create_order_draft` gets the user's messages next to the model's values. A value that
  is not in them is taken out and asked for. The model sends the customer's name as said, and Python
  looks it up. Unknown: "No customer found. Create a new one?" Several: the owner is asked which one.
  The model sends the delivery as days from today, day and month, or a weekday, never a year. Python
  works out the date from today in Asia/Kolkata. Touch type and length unit have no default: if they
  were not said, the draft asks. A unit said right next to the length ("18 inch", "size 14") counts as
  said, and so is a number said right after its label ("fineness 92", "purity 99"; the last one
  counts). A complete draft tells the model to say so and ask nothing more. A cut-short bill list
  says how many bills there are.
- **Added 2026-12-17, after a live chat gave a weight of 20 from "half touch 20":** a number counts
  for a field only when said with that field's label or unit: "fineness 92", "touch 20", "12 g",
  "weight 12", "final weight 19". Being somewhere in the message is no longer enough. Common
  misspellings count as the label ("fitness 92"). A wrong number is replaced by the one said with
  the label, and is then not asked again. The assistant cannot create customers: once the user agrees
  to a new one, the draft carries the name and the form opens its own Add New Customer box with it,
  so the owner adds them there. The model never decides on its own that a customer is new: the
  user's own "yes", "create" or "new" has to be in the chat. The evals check the filters of
  `list_orders` and compare counts with the service itself.
- **Options considered:** stricter instructions only; letting the model fill the whole form.
- **Why:** before, the models kept a 2025 date, a full touch that was never said and a default unit
  in the draft. Instructions did not stop it. Python checks catch it for every model, and in the
  evals no draft kept a wrong value with the guards on.
- **Trade-offs:** the check matches words, so a value said in other words (a Tamil number, a spelling
  from a voice transcript) is asked for again. One more question is cheaper than a wrong order.

## 47. The Shop Assistant is one stateless endpoint, and the chat fills the existing order form
- **Date:** 2026-12-17
- **Decision:** `POST /assistant/chat` gets the whole chat from the screen and runs one tool loop
  (`app/ai/agent.py`, at most 6 steps). The server keeps no chat. A finished draft is put into the
  existing Receiving form through its own store, as if typed; the owner adds the bill number and
  clicks Submit. "Fill the order form" works only when the draft has nothing missing. Limits: 60
  chats an hour per login, 20 per demo visit, 300 a day for the whole shop. Every chat writes one
  `activity_logs` row with the tools used, never the words. The evals run the same loop.
- **Options considered:** LangGraph with a Postgres checkpointer for the chat; a new order screen
  for the assistant; filling the form with whatever the draft has.
- **Why:** a chat needs no saved state, so no new table and nothing to clean up. The form already
  checks, calculates and prints bills; a second screen would have to repeat all of it. A form
  filled with gaps would show the form's defaults (half touch, inch), which are exactly the guesses
  decision 46 removes.
- **Trade-offs:** a long chat sends more tokens each time (cut at 20 messages). A daily count is not
  yet a money cap; the cost cap is a later item. The chat panel was built from the existing
  components without a Figma design first.

## 48. Voice notes become editable text; the provider is picked on the owner's own recordings
- **Date:** 2026-12-17
- **Decision:** A mic button in the chat box records a voice note in the browser and sends it to
  `POST /assistant/transcribe`. The text lands in the chat box for the owner to check and edit;
  the assistant runs only when they press Send. Groq's Whisper is the default (STT_PROVIDER,
  STT_MODEL), with the shop's words and model names as its spelling prompt. Gemini is the other
  candidate. `evals/compare_stt.py` scores them on 20 recorded Tamil/Tanglish lines
  (`docs/voice-samples.md`): word error rate, numbers heard exactly, names and shop words heard.
- **Options considered:** the browser's own speech recognition; sending the audio straight to the
  chat model; running the assistant on the transcript without showing it.
- **Why:** browser speech recognition is uneven for Tamil and differs per browser. A transcript the
  owner can fix stops a misheard "20" from becoming a weight. Both candidates use keys the project
  already has, on free plans.
- **Trade-offs:** the default is chosen before the recordings exist; the comparison may change it.
  The recordings stay on the owner's computer (`backend/evals/voice/` is ignored by git).

## 49. The Morning Shop Workflow is a fixed LangGraph workflow that waits for the owner
- **Date:** 2026-12-17
- **Decision:** Three steps run in parallel: a summary of yesterday, a loss check of the last week
  and reminder drafts for customers who owe and were not reminded in 7 days (at most 10). Python
  works out every number; the model writes three summary lines, a plain loss note and one
  friendly opening line per reminder, placed above the existing reminder message with its exact
  dues. A text with any number Python did not give is replaced by a plain template, as is any
  text when no model answers. The workflow then stops with LangGraph's `interrupt` and keeps its
  state in Postgres (migration 0007, the owner approved the four new tables). The owner ticks and
  edits reminders on the Morning report screen; only approved ones go out, through the same
  WhatsApp code with its allow-list and sandbox check. A GitHub Actions job makes the report at
  8:00; it sends nothing. This replaces the old automatic due reminders. A demo visit gets its
  own run and never sends.
- **Options considered:** an agent that decides what to check; sending reminders automatically;
  keeping the waiting report in activity_logs instead of LangGraph's checkpoints.
- **Why:** the steps never change, so a workflow is simpler to test and cheaper than an agent.
  Approval before sending is a project rule. Checkpoints let the run wait between two serverless
  requests and resume exactly where it stopped.
- **Trade-offs:** four library-owned tables, kept out of Alembic's comparison by name. Old
  checkpoints are not pruned yet (one small run a day).

## 50. One daily AI cost cap, token costs in the log, and sampled LangSmith traces
- **Date:** 2026-12-17
- **Decision:** Every model reply's tokens are priced (AI_PRICE_* settings) and added to one total
  per shop day in `rate_limits`; chat, voice and the morning run all stop once it reaches
  AI_DAILY_BUDGET_USD (default $1). Each activity log row for an AI action records its tokens and
  cost. LangSmith tracing is switched on by LANGSMITH_TRACING and a key, with a sampling rate for
  production.
- **Options considered:** counting requests only; a provider-side spending limit.
- **Why:** request counts do not follow cost when a chat runs several tool steps. Free plans have
  no spending limit to set, and a paid key must not be able to run up a bill through the public
  demo.
- **Trade-offs:** the prices are a deliberately high estimate, not the provider's bill, so the cap
  stops early. Set them to the real prices before using a paid key.

## 51. A larger eval set, the same checks locally and in LangSmith
- **Date:** 2026-12-17
- **Decision:** 40 ledger questions and 30 orders (`evals/cases.py`, `evals/more_cases.py`),
  15 reminder drafts and 15 loss checks (`evals/compare_morning.py`), and the voice comparison.
  Expected answers are worked out by the same Python services on the demo shop. Code checks grade
  numbers, fields and filters; a second model (GPT-OSS on Groq) scores reminder tone and loss
  explanations from 1 to 5. `evals/langsmith_evals.py` uploads the cases as a dataset and runs each
  model as an experiment.
- **Why:** 20 cases were too few to trust a score. A judge from another provider does not grade
  its own writing.
- **Trade-offs:** the judge is a model too; its scores are a guide, the code checks are the test.

## 52. A read-only MCP server on the same tools
- **Date:** 2026-12-17
- **Decision:** `app/mcp_server.py` (MCP Python SDK) offers search_customer, get_customer_dues,
  get_order, list_orders, get_daily_summary and get_loss_report over stdio, for Claude Desktop or
  any MCP client. Each call runs in a READ ONLY Postgres transaction. It is not deployed; it runs
  on the owner's computer.
- **Why:** the same typed tools as the assistant, so answers match. A read-only transaction makes
  "read-only" a rule of the database, not a promise of the code.

## 53. The morning run stays a workflow: a supervisor was tried and measured
- **Date:** 2026-12-24
- **Decision:** `evals/supervisor_morning.py` builds a supervisor multi-agent version of the
  morning run (the workflow's three steps as workers, a supervisor model choosing the next one and
  when to finish) and runs it against the real workflow on the same demo days, one LangSmith
  experiment each. Gemini 3.5 Flash-Lite, 10 days: both made all 10 reports correctly; the
  supervisor took 6.1 model requests per report against 2.1, 22.0 seconds against 6.8, and 1,166
  tokens against 693. GPT-OSS 120B, 8 days: the same accuracy, 43.7 seconds against 8.7. The app
  keeps the workflow; the supervisor stays an experiment in `evals/`.
- **Options considered:** making the supervisor the morning run; a supervisor with a structured
  output (tool call) route instead of a one-word answer.
- **Why:** the steps never change, so a model choosing them adds cost and waiting time and gains
  nothing; it can only add a way to skip or repeat a step (it did not, in these runs). This
  confirms the "simplest design that works" rule with numbers.
- **Trade-offs:** a small test (18 reports, demo data, free plans whose speed varies). The
  supervisor's workers are the workflow's own steps, so the test measures routing only, not
  workers that are agents themselves.

