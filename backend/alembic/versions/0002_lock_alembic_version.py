"""Keep Alembic's own table out of reach of Supabase's public API.

Revision ID: 0002
Revises: 0001
"""

from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE alembic_version ENABLE ROW LEVEL SECURITY")
    # Plain Postgres (local or CI) has no Supabase roles.
    op.execute(
        "DO $$ BEGIN "
        "IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) = 2 THEN "
        "REVOKE ALL ON TABLE alembic_version FROM anon, authenticated; "
        "END IF; END $$"
    )


def downgrade() -> None:
    raise RuntimeError("Refusing to re-open alembic_version to the public API.")
