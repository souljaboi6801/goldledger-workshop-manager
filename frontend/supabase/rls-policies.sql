-- Enable RLS on all tables
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE models ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE gold_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_types ENABLE ROW LEVEL SECURITY;

-- Policy: only authenticated users can read all data
CREATE POLICY "Authenticated users can read customers"
  ON customers FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can insert customers"
  ON customers FOR INSERT
  TO authenticated
  WITH CHECK (true);

CREATE POLICY "Authenticated users can update customers"
  ON customers FOR UPDATE
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can delete customers"
  ON customers FOR DELETE
  TO authenticated
  USING (true);

-- Models
CREATE POLICY "Authenticated read models" ON models FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert models" ON models FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated update models" ON models FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated delete models" ON models FOR DELETE TO authenticated USING (true);

-- Employees
CREATE POLICY "Authenticated read employees" ON employees FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert employees" ON employees FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated update employees" ON employees FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated delete employees" ON employees FOR DELETE TO authenticated USING (true);

-- Gold rates
CREATE POLICY "Authenticated read rates" ON gold_rates FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert rates" ON gold_rates FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated update rates" ON gold_rates FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated delete rates" ON gold_rates FOR DELETE TO authenticated USING (true);

-- Orders
CREATE POLICY "Authenticated read orders" ON orders FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert orders" ON orders FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated update orders" ON orders FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated delete orders" ON orders FOR DELETE TO authenticated USING (true);

-- Expenses
CREATE POLICY "Authenticated read expenses" ON expenses FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert expenses" ON expenses FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated update expenses" ON expenses FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated delete expenses" ON expenses FOR DELETE TO authenticated USING (true);

-- Expense types
CREATE POLICY "Authenticated read expense_types" ON expense_types FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated insert expense_types" ON expense_types FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated update expense_types" ON expense_types FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Authenticated delete expense_types" ON expense_types FOR DELETE TO authenticated USING (true);
