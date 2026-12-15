import { config } from "dotenv";
config({ path: ".env.local" });
config();

/**
 * One-time backfill: for every completed/delivered order that has no originalBalance
 * yet, freeze it to the order's current orderBalance (the completion-time value).
 * Run once: npx tsx scripts/backfill-original-balance.ts
 */
async function run() {
  const { prisma } = await import("../lib/prisma");

  const orders = await prisma.order.findMany({
    where: { status: { in: ["completed", "delivered"] }, originalBalance: null },
  });
  console.log(`Found ${orders.length} completed/delivered orders without originalBalance.`);

  let updated = 0;
  for (const o of orders) {
    await prisma.order.update({ where: { id: o.id }, data: { originalBalance: o.orderBalance } });
    console.log(`  Bill ${o.billNo} / Token ${o.tokenNo}: originalBalance = ${o.orderBalance}`);
    updated++;
  }
  console.log(`\n✓ Backfilled ${updated} order(s).`);
}

run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
