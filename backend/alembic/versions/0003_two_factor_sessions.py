"""New table: login sessions that have passed 2FA.

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "two_factor_sessions",
        sa.Column("session_id", sa.Text(), nullable=False),
        sa.Column("user_id", sa.Text(), nullable=False),
        sa.Column(
            "verified_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("session_id"),
    )
    # Only the backend may touch this table. If the public API could write to it,
    # anyone with the password could mark their own session as verified.
    op.execute("ALTER TABLE two_factor_sessions ENABLE ROW LEVEL SECURITY")
    op.execute(
        "DO $$ BEGIN "
        "IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) = 2 THEN "
        "REVOKE ALL ON TABLE two_factor_sessions FROM anon, authenticated; "
        "END IF; END $$"
    )


def downgrade() -> None:
    # Holds no business data: everyone just has to log in again.
    op.drop_table("two_factor_sessions")
