"""New tables: demo visits, and counters that slow down repeated attempts.

No existing table is changed.

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

TABLES = ("demo_sessions", "rate_limits")


def upgrade() -> None:
    # One row for each click on "Try the live demo". A demo login works without 2FA only while
    # its row is here and not expired. Same idea as two_factor_sessions, but kept apart, so a
    # demo visit can never count as an admin login.
    op.create_table(
        "demo_sessions",
        sa.Column("session_id", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("expires_at", postgresql.TIMESTAMP(precision=3), nullable=False),
        sa.PrimaryKeyConstraint("session_id"),
    )
    # How often something happened in one time window. `key` is an action plus a keyed hash of the
    # IP address, email or session: the address itself is never stored.
    op.create_table(
        "rate_limits",
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("window_start", postgresql.TIMESTAMP(precision=3), nullable=False),
        sa.Column("count", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.PrimaryKeyConstraint("key", "window_start"),
    )
    # Only the backend may touch these tables.
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(
            "DO $$ BEGIN "
            "IF (SELECT count(*) FROM pg_roles "
            "WHERE rolname IN ('anon', 'authenticated')) = 2 THEN "
            f"REVOKE ALL ON TABLE {table} FROM anon, authenticated; "
            "END IF; END $$"
        )


def downgrade() -> None:
    # No business data: demo visitors just have to click the button again.
    for table in TABLES:
        op.drop_table(table)
