import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
config({ path: ".env.local" });
config();
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

console.log("=== CUSTOMER CHECK ===");
// Usage: node scripts/diagnose-orders.mjs "<customer name or part of it>"
const nameQuery = process.argv[2];
if (!nameQuery) { console.error("Usage: node scripts/diagnose-orders.mjs \"<customer name>\""); process.exit(1); }
const customer = await prisma.customer.findFirst({ where: { name: { contains: nameQuery, mode: "insensitive" } } });
console.log("Customer found:", customer ? { id: customer.id, code: customer.customerCode, name: customer.name } : null);

if (customer) {
  console.log("\n=== ORDERS FOR THIS CUSTOMER (by customerId) ===");
  const orders = await prisma.order.findMany({ where: { customerId: customer.id } });
  console.log(`Found ${orders.length} orders via customerId=${customer.id}`);
  orders.forEach((o) => console.log(`- Token ${o.tokenNo}, Status: ${o.status}, customerId: ${o.customerId}`));

  console.log("\n=== DRILL-DOWN ROUTE QUERY (with duePayments include) ===");
  try {
    const drill = await prisma.order.findMany({
      where: { customerId: customer.id },
      include: {
        model: { select: { name: true } },
        employee: { select: { name: true } },
        customer: { select: { name: true, phone: true, city: true, customerCode: true } },
        duePayments: { select: { amountPaid: true, balanceDue: true, paidAt: true, notes: true }, orderBy: { paidAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });
    console.log(`Drill query returned ${drill.length} orders (this is what the API returns)`);
  } catch (e) {
    console.log("DRILL QUERY THREW:", e.message);
  }
}

console.log("\n=== TOP-CUSTOMERS COUNT SOURCE (groupBy) ===");
const grouped = await prisma.order.groupBy({ by: ["customerId"], _count: { id: true }, orderBy: { _count: { id: "desc" } }, take: 5 });
for (const g of grouped) {
  const c = await prisma.customer.findUnique({ where: { id: g.customerId }, select: { name: true, customerCode: true } });
  console.log(`- customerId=${g.customerId} code=${c?.customerCode} name=${c?.name} → _count.id=${g._count.id}`);
}

console.log("\n=== TOTALS ===");
console.log("Total orders:", await prisma.order.count());
console.log("Orders with empty/missing model:", await prisma.order.count({ where: { modelId: null } }));
const statuses = await prisma.order.groupBy({ by: ["status"], _count: true });
console.log("Status breakdown:", statuses.map((s) => `${s.status}=${s._count}`).join(", "));

await prisma.$disconnect();
