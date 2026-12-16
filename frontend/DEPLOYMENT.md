# Deployment

See Phase 9 in [docs/MIGRATION_PLAN.md](../docs/MIGRATION_PLAN.md). Frontend and backend both
run on Vercel.

- Never run `prisma db push`: the database schema is managed by Alembic (`backend/alembic`).
- Variable names are in `frontend/.env.example` and `backend/.env.example`.
