"""Two new columns in orders: when an item was finished, and when it was delivered.

Only adds empty columns. No existing column or row is changed. Orders finished before this
migration keep NULL, because their dates were never saved.

Revision ID: 0006
Revises: 0005
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("orders", sa.Column("completed_at", postgresql.TIMESTAMP(precision=3)))
    op.add_column("orders", sa.Column("delivered_at", postgresql.TIMESTAMP(precision=3)))


def downgrade() -> None:
    # Loses the saved dates. Nothing else depends on them.
    op.drop_column("orders", "delivered_at")
    op.drop_column("orders", "completed_at")
