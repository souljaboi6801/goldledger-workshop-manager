"""Close Supabase's public Data API: logged-in users lose direct table access.

Until now any Supabase login could read and change the business tables directly, without
the app and without 2FA. The app does not use that path: the backend connects as postgres,
which keeps its access. No table, column or row is changed.

Revision ID: 0004
Revises: 0003
"""

from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

BUSINESS_TABLES = (
    "customers",
    "models",
    "employees",
    "gold_rates",
    "orders",
    "due_payments",
    "gold_rate_history",
    "expenses",
    "expense_types",
    "activity_logs",
)
SEQUENCES = ("gold_rate_history_id_seq", '"LoginOtp_id_seq"')


def upgrade() -> None:
    statements = [
        f"REVOKE ALL ON TABLE {', '.join(BUSINESS_TABLES)} FROM anon, authenticated;",
        f"REVOKE ALL ON SEQUENCE {', '.join(SEQUENCES)} FROM anon, authenticated;",
    ]
    # The "allow everything" policies go too. With RLS on and no policy, the tables stay
    # closed even if the privileges are ever granted again by mistake.
    for table in BUSINESS_TABLES:
        for action in ("select", "insert", "update", "delete"):
            statements.append(f"DROP POLICY IF EXISTS auth_{action}_{table} ON {table};")
    # Plain Postgres (local or CI) may have no Supabase roles.
    op.execute(
        "DO $$ BEGIN "
        "IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) = 2 THEN "
        + " ".join(statements)
        + " END IF; END $$"
    )


def downgrade() -> None:
    raise RuntimeError("Refusing to re-open the business tables to the public API.")
