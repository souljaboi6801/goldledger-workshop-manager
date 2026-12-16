# Going online

Two Vercel projects from this repository (decision 35). Both start again on every push to `main`.
Secrets are typed into Vercel and GitHub by hand and are never written into a file here.

**Always make new projects.** Never connect this repository to the project of the real shop.

## 1. Backend project

- Import the repository, **Root Directory** `backend`.
- Add these for **Production** only. The values are the ones in `backend/.env`, except where noted.

| Name | Value |
|---|---|
| `DATABASE_URL` | transaction pooler, port 6543 |
| `DIRECT_URL` | session pooler, port 5432 (migrations) |
| `SUPABASE_URL`, `SUPABASE_JWKS_URL` | as in `.env` |
| `FRONTEND_URL` | address of the frontend, for example `https://….vercel.app`. First any placeholder address, see step 3 |
| `SHOP_NAME` | `Demo Jewellery Works` |
| `ADMIN_2FA_EMAIL`, `RESEND_API_KEY`, `RESEND_FROM` | as in `.env` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` | as in `.env` (sandbox) |
| `WHATSAPP_ALLOWED_NUMBERS` | as in `.env` |
| `CRON_SECRET` | new: at least 32 random characters |

- Keep "Automatically expose System Environment Variables" on. The visitor limits need it.
- Check: `https://<backend>/health` shows `"status":"ok"`.

Before each production deploy, `scripts/before_deploy.py` runs the Alembic migrations. If one fails,
the old version stays online.

## 2. Frontend project

- Import the same repository again, **Root Directory** `frontend`.
- Everything here is public, because it ends up in the browser. Never add a secret.

| Name | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | address of the backend, without `/` at the end |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | as in `frontend/.env.local` |
| `NEXT_PUBLIC_SHOP_NAME` | `Demo Jewellery Works` |
| `NEXT_PUBLIC_APP_NAME` | `GoldLedger — Smart Workshop Manager` |

They are built into the pages, so a change needs a new deploy.

## 3. Connect them

1. In the backend project, set `FRONTEND_URL` to the real address of the frontend and redeploy.
2. In GitHub, Settings → Secrets and variables → Actions: the **variable** `API_URL` (the backend
   address) and the **secret** `CRON_SECRET` (the same text as in Vercel).
3. In GitHub, Actions → "Reset the demo" → Run workflow. It must turn green.

## If something is wrong

- **"Could not reach the server" on every page:** `FRONTEND_URL` or `NEXT_PUBLIC_API_URL` does not
  match the real address exactly, or the project was not deployed again after the change.
- **A bad version is online:** Vercel → Deployments → the last good one → Instant Rollback. This
  does not undo a database migration, so migrations only ever add things.
- **Switch the demo off:** set `DEMO_ENABLED=false` in the backend project and redeploy.
