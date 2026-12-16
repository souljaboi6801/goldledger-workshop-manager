# Deployment

See Phase 9 in [docs/PLAN.md](../docs/PLAN.md). Frontend and backend both run on Vercel.

- The frontend needs only the public variables in `frontend/.env.example`. It has no API routes
  and no database access; every request goes to the Python API.
- Secrets belong to the backend (`backend/.env.example`).
- The database schema is managed by Alembic (`backend/alembic`).
