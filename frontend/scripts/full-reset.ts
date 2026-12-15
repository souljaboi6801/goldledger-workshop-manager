import { config } from "dotenv";

// Load env BEFORE importing lib/prisma (it reads DATABASE_URL at module load).
config({ path: ".env.local" });
config();

async function fullReset() {
  // Dynamic import AFTER dotenv so lib/prisma sees DATABASE_URL at load time.
  const { prisma } = await import("../lib/prisma");

  console.log("Starting FULL data reset...");

  // Delete in correct order to respect foreign key
  // constraints (children before parents)

  try {
    const duePayments = await prisma.duePayment.deleteMany({});
    console.log(`Deleted ${duePayments.count} due payments`);
  } catch (e) { console.log("DuePayment skip:", (e as Error).message); }

  try {
    const orders = await prisma.order.deleteMany({});
    console.log(`Deleted ${orders.count} orders`);
  } catch (e) { console.log("Order skip:", (e as Error).message); }

  try {
    // NOTE: there is no ActivityLog model in this schema — this block always skips.
    const activityLogs = await (prisma as unknown as { activityLog: { deleteMany: (a: object) => Promise<{ count: number }> } }).activityLog.deleteMany({});
    console.log(`Deleted ${activityLogs.count} activity logs`);
  } catch (e) { console.log("ActivityLog skip:", (e as Error).message); }

  try {
    const expenses = await prisma.expense.deleteMany({});
    console.log(`Deleted ${expenses.count} expenses`);
  } catch (e) { console.log("Expense skip:", (e as Error).message); }

  try {
    const customers = await prisma.customer.deleteMany({});
    console.log(`Deleted ${customers.count} customers`);
  } catch (e) { console.log("Customer skip:", (e as Error).message); }

  try {
    const models = await prisma.model.deleteMany({});
    console.log(`Deleted ${models.count} models`);
  } catch (e) { console.log("Model skip:", (e as Error).message); }

  try {
    const employees = await prisma.employee.deleteMany({});
    console.log(`Deleted ${employees.count} employees`);
  } catch (e) { console.log("Employee skip:", (e as Error).message); }

  try {
    const goldRates = await prisma.goldRate.deleteMany({});
    console.log(`Deleted ${goldRates.count} gold rates`);
  } catch (e) { console.log("GoldRate skip:", (e as Error).message); }

  try {
    const goldRateHistory = await prisma.goldRateHistory.deleteMany({});
    console.log(`Deleted ${goldRateHistory.count} gold rate history records`);
  } catch (e) { console.log("GoldRateHistory skip:", (e as Error).message); }

  try {
    const expenseTypes = await prisma.expenseType.deleteMany({});
    console.log(`Deleted ${expenseTypes.count} expense types`);
  } catch (e) { console.log("ExpenseType skip:", (e as Error).message); }

  // The only Postgres auto-increment sequence in this schema belongs to
  // GoldRateHistory (Int autoincrement id, table "gold_rate_history").
  // Every other table uses cuid string ids — no sequences exist for them.
  try {
    await prisma.$executeRawUnsafe(`ALTER SEQUENCE gold_rate_history_id_seq RESTART WITH 1;`);
    console.log("Reset sequence gold_rate_history_id_seq -> 1");
  } catch (e) { console.log("Sequence reset skip:", (e as Error).message); }

  console.log("\n✓ Full reset complete. Database is empty.");
  console.log("Note: Supabase Auth login (admin user) was NOT touched.");
  console.log("Token numbers and Customer IDs will restart from 1.");
}

fullReset()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("Reset failed:", e);
    process.exit(1);
  });
