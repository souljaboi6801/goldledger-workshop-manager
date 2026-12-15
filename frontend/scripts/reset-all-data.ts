import dotenv from "dotenv";
// Load env BEFORE importing the prisma singleton (lib/prisma reads DATABASE_URL at import time).
dotenv.config({ path: ".env.local" });
dotenv.config(); // fallback to .env

async function resetAllData() {
  const { prisma } = await import("../lib/prisma");

  console.log("Starting full data reset...");
  console.log("Auth users are NOT touched.");
  console.log("─────────────────────────────");

  // Delete in correct order to respect foreign key constraints — children before parents.

  // 1. Activity logs
  try {
    const r = await prisma.activityLog.deleteMany({});
    console.log(`✓ ActivityLog: ${r.count} deleted`);
  } catch {
    console.log("ActivityLog: skipped or empty");
  }

  // 2. Login OTPs
  try {
    const r = await prisma.loginOtp.deleteMany({});
    console.log(`✓ LoginOtp: ${r.count} deleted`);
  } catch {
    console.log("LoginOtp: skipped or empty");
  }

  // 3. Due payments
  try {
    const r = await prisma.duePayment.deleteMany({});
    console.log(`✓ DuePayment: ${r.count} deleted`);
  } catch {
    console.log("DuePayment: skipped or empty");
  }

  // 4. Orders
  try {
    const r = await prisma.order.deleteMany({});
    console.log(`✓ Order: ${r.count} deleted`);
  } catch {
    console.log("Order: skipped or empty");
  }

  // 5. Customers
  try {
    const r = await prisma.customer.deleteMany({});
    console.log(`✓ Customer: ${r.count} deleted`);
  } catch {
    console.log("Customer: skipped or empty");
  }

  // 6. Expenses
  try {
    const r = await prisma.expense.deleteMany({});
    console.log(`✓ Expense: ${r.count} deleted`);
  } catch {
    console.log("Expense: skipped or empty");
  }

  // 7. Gold rates
  try {
    const r = await prisma.goldRate.deleteMany({});
    console.log(`✓ GoldRate: ${r.count} deleted`);
  } catch {
    console.log("GoldRate: skipped or empty");
  }

  // 7b. Gold rate history (also transactional — clear it too)
  try {
    const r = await prisma.goldRateHistory.deleteMany({});
    console.log(`✓ GoldRateHistory: ${r.count} deleted`);
  } catch {
    console.log("GoldRateHistory: skipped or empty");
  }

  // 8. Employees
  try {
    const r = await prisma.employee.deleteMany({});
    console.log(`✓ Employee: ${r.count} deleted`);
  } catch {
    console.log("Employee: skipped or empty");
  }

  // 9. Models
  try {
    const r = await prisma.model.deleteMany({});
    console.log(`✓ Model: ${r.count} deleted`);
  } catch {
    console.log("Model: skipped or empty");
  }

  // 10. Expense types
  try {
    const r = await prisma.expenseType.deleteMany({});
    console.log(`✓ ExpenseType: ${r.count} deleted`);
  } catch {
    console.log("ExpenseType: skipped or empty");
  }

  console.log("─────────────────────────────");
  console.log("✓ Reset complete.");
  console.log("Token and Bill numbers will restart from 1.");
  console.log("Customer codes will restart from 1.");
  console.log("Supabase Auth users are untouched.");
}

resetAllData()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("Reset failed:", e);
    process.exit(1);
  });
