-- =====================================================================
-- Row Level Security for ALL public tables (gold-due-dev).
-- Safe to re-run: policies are dropped and recreated.
--
-- The app itself talks to Postgres as the `postgres` role (Prisma now,
-- SQLAlchemy later), which bypasses RLS. These rules protect the
-- Supabase Data API (PostgREST), which is reachable with the public
-- anon key:
--   * anon          -> no access to any table
--   * authenticated -> full CRUD on business tables
--   * "LoginOtp"    -> no access for anon OR authenticated (OTP codes)
-- =====================================================================

-- 1) Enable RLS on every table (including the ones the live app missed)
ALTER TABLE customers         ENABLE ROW LEVEL SECURITY;
ALTER TABLE models            ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees         ENABLE ROW LEVEL SECURITY;
ALTER TABLE gold_rates        ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders            ENABLE ROW LEVEL SECURITY;
ALTER TABLE due_payments      ENABLE ROW LEVEL SECURITY;
ALTER TABLE gold_rate_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses          ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_types     ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs     ENABLE ROW LEVEL SECURITY;
ALTER TABLE "LoginOtp"        ENABLE ROW LEVEL SECURITY;

-- 2) Business tables: authenticated users get full CRUD, anon gets nothing
DO $$
DECLARE
  t text;
  tables text[] := ARRAY[
    'customers', 'models', 'employees', 'gold_rates', 'orders',
    'due_payments', 'gold_rate_history', 'expenses', 'expense_types',
    'activity_logs'
  ];
BEGIN
  FOREACH t IN ARRAY tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'auth_select_' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'auth_insert_' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'auth_update_' || t, t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', 'auth_delete_' || t, t);

    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (true)',
                   'auth_select_' || t, t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT TO authenticated WITH CHECK (true)',
                   'auth_insert_' || t, t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE TO authenticated USING (true) WITH CHECK (true)',
                   'auth_update_' || t, t);
    EXECUTE format('CREATE POLICY %I ON %I FOR DELETE TO authenticated USING (true)',
                   'auth_delete_' || t, t);

    -- anon must not touch business data at all
    EXECUTE format('REVOKE ALL ON TABLE %I FROM anon', t);
  END LOOP;
END $$;

-- 3) "LoginOtp": RLS on, NO policies, and no table privileges for API roles.
--    Only the server (postgres role) can read or write OTP codes.
REVOKE ALL ON TABLE "LoginOtp" FROM anon, authenticated;

-- 4) Remove the old per-table policy names from the previous version of this file
--    (no-op on a fresh database).
DROP POLICY IF EXISTS "Authenticated users can read customers"   ON customers;
DROP POLICY IF EXISTS "Authenticated users can insert customers" ON customers;
DROP POLICY IF EXISTS "Authenticated users can update customers" ON customers;
DROP POLICY IF EXISTS "Authenticated users can delete customers" ON customers;
DROP POLICY IF EXISTS "Authenticated read models"            ON models;
DROP POLICY IF EXISTS "Authenticated insert models"          ON models;
DROP POLICY IF EXISTS "Authenticated update models"          ON models;
DROP POLICY IF EXISTS "Authenticated delete models"          ON models;
DROP POLICY IF EXISTS "Authenticated read employees"         ON employees;
DROP POLICY IF EXISTS "Authenticated insert employees"       ON employees;
DROP POLICY IF EXISTS "Authenticated update employees"       ON employees;
DROP POLICY IF EXISTS "Authenticated delete employees"       ON employees;
DROP POLICY IF EXISTS "Authenticated read rates"             ON gold_rates;
DROP POLICY IF EXISTS "Authenticated insert rates"           ON gold_rates;
DROP POLICY IF EXISTS "Authenticated update rates"           ON gold_rates;
DROP POLICY IF EXISTS "Authenticated delete rates"           ON gold_rates;
DROP POLICY IF EXISTS "Authenticated read orders"            ON orders;
DROP POLICY IF EXISTS "Authenticated insert orders"          ON orders;
DROP POLICY IF EXISTS "Authenticated update orders"          ON orders;
DROP POLICY IF EXISTS "Authenticated delete orders"          ON orders;
DROP POLICY IF EXISTS "Authenticated read expenses"          ON expenses;
DROP POLICY IF EXISTS "Authenticated insert expenses"        ON expenses;
DROP POLICY IF EXISTS "Authenticated update expenses"        ON expenses;
DROP POLICY IF EXISTS "Authenticated delete expenses"        ON expenses;
DROP POLICY IF EXISTS "Authenticated read expense_types"     ON expense_types;
DROP POLICY IF EXISTS "Authenticated insert expense_types"   ON expense_types;
DROP POLICY IF EXISTS "Authenticated update expense_types"   ON expense_types;
DROP POLICY IF EXISTS "Authenticated delete expense_types"   ON expense_types;
