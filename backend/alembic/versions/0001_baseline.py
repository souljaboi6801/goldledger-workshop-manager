"""Baseline: the schema exactly as Prisma created it, plus its RLS rules.

The existing database is STAMPED with this revision, never upgraded to it.
upgrade() only runs on a new, empty database.

Revision ID: 0001
Revises:
Create Date: 2026-12-15 23:29:09.060713
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0001"
down_revision = None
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
POLICY_RULES = {
    "select": "USING (true)",
    "insert": "WITH CHECK (true)",
    "update": "USING (true) WITH CHECK (true)",
    "delete": "USING (true)",
}


def upgrade() -> None:
    op.create_table(
        "LoginOtp",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("otp", sa.Text(), nullable=False),
        sa.Column("expiresAt", postgresql.TIMESTAMP(precision=3), nullable=False),
        sa.Column("used", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("attempts", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column(
            "createdAt",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("LoginOtp_email_idx", "LoginOtp", ["email"], unique=False)
    op.create_table(
        "activity_logs",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("entity_type", sa.Text(), nullable=False),
        sa.Column("entity_id", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "metadata", postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=True
        ),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "customers",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("customer_code", sa.Text(), nullable=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("phone", sa.Text(), nullable=True),
        sa.Column("city", sa.Text(), nullable=True),
        sa.Column("id_proof_type", sa.Text(), nullable=True),
        sa.Column("id_proof_number", sa.Text(), nullable=True),
        sa.Column("address", sa.Text(), nullable=True),
        sa.Column("total_due", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("last_whatsapp_alert_at", postgresql.TIMESTAMP(precision=3), nullable=True),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("updated_at", postgresql.TIMESTAMP(precision=3), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("customers_customer_code_key", "customers", ["customer_code"], unique=True)
    op.create_index("customers_phone_key", "customers", ["phone"], unique=True)
    op.create_table(
        "employees",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("phone", sa.Text(), nullable=True),
        sa.Column(
            "joined_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("updated_at", postgresql.TIMESTAMP(precision=3), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "expense_types",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("expense_types_name_key", "expense_types", ["name"], unique=True)
    op.create_table(
        "expenses",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("amount", sa.Double(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "date",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("created_by", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("updated_at", postgresql.TIMESTAMP(precision=3), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "gold_rate_history",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("karat", sa.Text(), nullable=False),
        sa.Column("rate", sa.Double(), nullable=False),
        sa.Column("source", sa.Text(), server_default=sa.text("'manual'"), nullable=False),
        sa.Column(
            "recorded_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "gold_rates",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("karat", sa.Text(), nullable=False),
        sa.Column("rate_per_gram", sa.Double(), nullable=False),
        sa.Column(
            "updated_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "models",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("code", sa.Text(), nullable=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("karat", sa.Text(), nullable=True),
        sa.Column(
            "making_charge_percent", sa.Double(), server_default=sa.text("0"), nullable=False
        ),
        sa.Column("weight_range", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("updated_at", postgresql.TIMESTAMP(precision=3), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("models_code_key", "models", ["code"], unique=True)
    op.create_table(
        "orders",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("token_no", sa.Integer(), nullable=False),
        sa.Column("bill_no", sa.Text(), nullable=False),
        sa.Column(
            "rec_date",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("contact_no", sa.Text(), nullable=False),
        sa.Column("customer_id", sa.Text(), nullable=False),
        sa.Column("model_id", sa.Text(), nullable=True),
        sa.Column("employee_id", sa.Text(), nullable=True),
        sa.Column("weight", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("fineness", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("full_touch", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("half_touch", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("touch_mode", sa.Text(), server_default=sa.text("'half'"), nullable=True),
        sa.Column("touch_value", sa.Double(), server_default=sa.text("0"), nullable=True),
        sa.Column("touch_type", sa.Text(), server_default=sa.text("'half'"), nullable=True),
        sa.Column("custom_purity", sa.Double(), nullable=True),
        sa.Column("length", sa.Text(), nullable=True),
        sa.Column("length_unit", sa.Text(), server_default=sa.text("'INCH'"), nullable=False),
        sa.Column("clip", sa.Text(), nullable=True),
        sa.Column("phone_order", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("seal", sa.Text(), nullable=True),
        sa.Column("final_weight", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("balance", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("wastage", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("making_charges", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("expected_delivery", postgresql.TIMESTAMP(precision=3), nullable=True),
        sa.Column("finished_weight", sa.Double(), nullable=True),
        sa.Column("total_weight", sa.Double(), nullable=True),
        sa.Column("given_weight", sa.Double(), nullable=True),
        sa.Column("order_balance", sa.Double(), server_default=sa.text("0"), nullable=False),
        sa.Column("original_balance", sa.Double(), nullable=True),
        sa.Column("status", sa.Text(), server_default=sa.text("'receiving'"), nullable=False),
        sa.Column(
            "processing_confirmed", sa.Boolean(), server_default=sa.text("false"), nullable=False
        ),
        sa.Column("processing_confirmed_at", postgresql.TIMESTAMP(precision=3), nullable=True),
        sa.Column(
            "gold_returned_immediately",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column("is_rework", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("remarks", sa.Text(), nullable=True),
        sa.Column("weight_remarks", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.Column("updated_at", postgresql.TIMESTAMP(precision=3), nullable=False),
        sa.ForeignKeyConstraint(
            ["customer_id"],
            ["customers.id"],
            name="orders_customer_id_fkey",
            onupdate="CASCADE",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["employee_id"],
            ["employees.id"],
            name="orders_employee_id_fkey",
            onupdate="CASCADE",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["model_id"],
            ["models.id"],
            name="orders_model_id_fkey",
            onupdate="CASCADE",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_table(
        "due_payments",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("customer_id", sa.Text(), nullable=False),
        sa.Column("related_order_id", sa.Text(), nullable=True),
        sa.Column("previous_due", sa.Double(), nullable=False),
        sa.Column("amount_paid", sa.Double(), nullable=False),
        sa.Column("balance_due", sa.Double(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "paid_at",
            postgresql.TIMESTAMP(precision=3),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["customer_id"],
            ["customers.id"],
            name="due_payments_customer_id_fkey",
            onupdate="CASCADE",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["related_order_id"],
            ["orders.id"],
            name="due_payments_related_order_id_fkey",
            onupdate="CASCADE",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    _enable_rls()


def _enable_rls() -> None:
    """Same rules as frontend/supabase/rls-policies.sql: the API roles get no OTP access."""
    for table in (*BUSINESS_TABLES, "LoginOtp"):
        op.execute(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY')

    # Plain Postgres (local or CI) has no Supabase roles, so policies are conditional.
    statements = ['REVOKE ALL ON TABLE "LoginOtp" FROM anon, authenticated;']
    for table in BUSINESS_TABLES:
        statements.append(f"REVOKE ALL ON TABLE {table} FROM anon;")
        for action, rule in POLICY_RULES.items():
            statements.append(
                f"CREATE POLICY auth_{action}_{table} ON {table} "
                f"FOR {action.upper()} TO authenticated {rule};"
            )
    op.execute(
        "DO $$ BEGIN "
        "IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon', 'authenticated')) = 2 THEN "
        + " ".join(statements)
        + " END IF; END $$"
    )


def downgrade() -> None:
    raise RuntimeError("Refusing to undo the baseline: it would drop every table and its data.")
