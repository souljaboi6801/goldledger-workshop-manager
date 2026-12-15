import { config } from "dotenv";

config({ path: ".env.local" });
config();

async function check() {
  const { prisma } = await import("../lib/prisma");

  // Show every order, grouped by bill+token, sorted by id asc within each group.
  const orders = await prisma.order.findMany({
    include: { model: true },
    orderBy: [{ tokenNo: "asc" }, { id: "asc" }],
  });

  const groups = new Map<string, typeof orders>();
  for (const o of orders) {
    const key = `${o.billNo}-${o.tokenNo}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(o);
  }

  for (const [key, items] of groups) {
    console.log(`\n========== Bill ${key} (${items.length} item${items.length === 1 ? "" : "s"}) ==========`);
    items.forEach((o, idx) => {
      console.log(`  [idAsc#${idx}] id=${o.id}`);
      console.log(`     model=${o.model?.name ?? "—"}  status=${o.status}`);
      console.log(`     createdAt=${o.createdAt.toISOString()}`);
      console.log(`     weight=${o.weight}  finishedWeight=${o.finishedWeight}  wastage=${o.wastage}  totalWeight=${o.totalWeight}  orderBalance=${o.orderBalance}`);
    });
  }
}

check().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
