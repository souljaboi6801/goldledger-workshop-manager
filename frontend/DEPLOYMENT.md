# Deployment Checklist

Deploying the **Gold Jewellery Admin Panel** (Next.js 16 + Prisma 7 + Supabase) to Vercel.

## Environment Variables Required on Vercel

Copy these **exact variable names** and their values from your local `.env.local`
into Vercel → Project → Settings → **Environment Variables** (set for Production,
Preview, and Development as needed). Values are intentionally not listed here — never
commit secrets.

| Variable | Notes |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/publishable key (public) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** — server-only Supabase service role key |
| `DATABASE_URL` | **Secret** — Postgres pooler URL (transaction mode, `:6543`, `pgbouncer=true`); used by the app at runtime |
| `DIRECT_URL` | **Secret** — Postgres session-mode pooler URL (`:5432`); used by Prisma CLI / migrations |
| `TWILIO_ACCOUNT_SID` | **Secret** — Twilio account SID |
| `TWILIO_AUTH_TOKEN` | **Secret** — Twilio auth token |
| `TWILIO_WHATSAPP_FROM` | Twilio WhatsApp sender, e.g. `whatsapp:+1XXXXXXXXXX` (currently the Twilio sandbox number) |
| `NEXT_PUBLIC_SHOP_NAME` | Shop name shown in UI / WhatsApp messages |

> All nine variables above are present in `.env.local`. The `NEXT_PUBLIC_*` ones are
> exposed to the browser by design; the rest must stay server-side only.

## Build Settings on Vercel

- **Framework Preset:** Next.js
- **Build Command:** `npm run build` (runs `prisma generate && next build`)
- **Output Directory:** `.next` (default)
- **Install Command:** `npm install` (default)
- **Node version:** 20.x or later (matches `@types/node` ^20)

## Notes

- `prisma generate` runs as part of the build so the Prisma Client is generated on
  Vercel (the generated client is gitignored).
- The Prisma datasource URL is read from `process.env` via `prisma.config.ts`
  (`DIRECT_URL ?? DATABASE_URL`) for the CLI, and the runtime client uses the
  `PrismaPg` adapter with `DATABASE_URL`.
- The database schema is managed with `prisma db push` (run locally against Supabase);
  there is no migration step in the Vercel build.

## Post-Deployment Test Checklist

- [ ] Login page loads
- [ ] Can log in with admin credentials
- [ ] Receiving tab loads and can create order
- [ ] Pending tab shows orders
- [ ] Completed tab works
- [ ] Due tab shows correct balances
- [ ] WhatsApp test message sends successfully
- [ ] Dashboard stats display correctly
- [ ] Reports tab loads without errors
