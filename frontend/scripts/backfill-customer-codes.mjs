// One-off: assign sequential customer codes ("1", "2", …) to existing customers
// that don't have one yet, ordered by creation date (oldest = 1).
//   node scripts/backfill-customer-codes.mjs
import { config } from "dotenv";
import pg from "pg";

config({ path: ".env.local" });
config(); // fallback to .env

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  console.error("No DIRECT_URL / DATABASE_URL found in env");
  process.exit(1);
}

const client = new pg.Client({ connectionString });
await client.connect();

// Start numbering after the current max numeric code so we never collide
// with codes already assigned by the app.
const { rows: maxRows } = await client.query(
  `SELECT COALESCE(MAX(NULLIF(customer_code, '')::int), 0) AS max FROM customers
   WHERE customer_code ~ '^[0-9]+$'`
);
const start = Number(maxRows[0].max) || 0;

const { rowCount } = await client.query(
  `WITH ordered AS (
     SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS rn
     FROM customers
     WHERE customer_code IS NULL OR customer_code = ''
   )
   UPDATE customers c
   SET customer_code = (o.rn + $1)::text
   FROM ordered o
   WHERE c.id = o.id`,
  [start]
);

console.log(`Backfilled ${rowCount} customer code(s), starting from ${start + 1}.`);
await client.end();
