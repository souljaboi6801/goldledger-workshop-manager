import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
}

export async function GET(req: NextRequest) {
  try {
    await requireAuth();
    const { searchParams } = new URL(req.url);
    const type = searchParams.get("type");
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const year = parseInt(searchParams.get("year") ?? new Date().getFullYear().toString());

    if (type === "monthly") {
      const months = Array.from({ length: 12 }, (_, i) => i);
      const data = await Promise.all(
        months.map(async (m) => {
          const start = new Date(year, m, 1);
          const end = new Date(year, m + 1, 0, 23, 59, 59);

          const [orders, expenses] = await Promise.all([
            prisma.order.aggregate({
              where: {
                updatedAt: { gte: start, lte: end },
                status: { in: ["completed", "delivered"] },
              },
              _sum: { makingCharges: true, orderBalance: true },
            }),
            prisma.expense.aggregate({
              where: { date: { gte: start, lte: end } },
              _sum: { amount: true },
            }),
          ]);

          return {
            month: new Date(year, m).toLocaleString("en-IN", { month: "short" }),
            revenue: orders._sum?.makingCharges ?? 0,
            expense: expenses._sum?.amount ?? 0,
            // FIX 20: net due (grams) created from completed orders this month
            due: orders._sum?.orderBalance ?? 0,
          };
        })
      );
      return NextResponse.json({ data });
    }

    if (type === "top-customers") {
      const customers = await prisma.order.groupBy({
        by: ["customerId"],
        _sum: { makingCharges: true },
        _count: { id: true },
        orderBy: { _sum: { makingCharges: "desc" } },
      });

      const customerIds = customers.map(c => c.customerId);
      const customerDetails = await prisma.customer.findMany({
        where: { id: { in: customerIds } },
      });

      return NextResponse.json({
        data: customers.map(c => ({
          ...c,
          customer: customerDetails.find(cd => cd.id === c.customerId),
        })),
      });
    }

    if (type === "employee") {
      const data = await prisma.order.groupBy({
        by: ["employeeId"],
        _count: { id: true },
        _sum: { makingCharges: true },
      });

      const employeeIds = data.map(d => d.employeeId).filter(Boolean) as string[];
      const employees = await prisma.employee.findMany({ where: { id: { in: employeeIds } } });

      return NextResponse.json({
        data: data.map(d => ({
          ...d,
          employee: employees.find(e => e.id === d.employeeId),
        })),
      });
    }

    const where: Record<string, unknown> = {};
    if (startDate || endDate) {
      where.recDate = {
        ...(startDate ? { gte: new Date(startDate) } : {}),
        ...(endDate ? { lte: new Date(endDate) } : {}),
      };
    }
    if (searchParams.get("status") && searchParams.get("status") !== "all") {
      where.status = searchParams.get("status");
    }
    if (searchParams.get("customerId")) where.customerId = searchParams.get("customerId");

    const orders = await prisma.order.findMany({
      where,
      include: {
        customer: true, model: true, employee: true,
        duePayments: { select: { amountPaid: true, balanceDue: true, paidAt: true, notes: true }, orderBy: { paidAt: "asc" } },
      },
      orderBy: { recDate: "desc" },
    });

    return NextResponse.json({ data: orders ?? [] });
  } catch (error) {
    // Always return a valid JSON shape ({ data: [] }) so the UI never crashes
    // with "Query data cannot be undefined".
    console.error("Report API error:", error);
    return NextResponse.json({ data: [] }, { status: 200 });
  }
}
