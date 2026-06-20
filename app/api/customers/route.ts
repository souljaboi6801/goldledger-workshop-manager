import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const customerSchema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  city: z.string().optional(),
  address: z.string().optional(),
});

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

/** Next sequential customer code ("1", "2", "3", …) based on the highest existing one. */
async function nextCustomerCode(): Promise<string> {
  const existing = await prisma.customer.findMany({ select: { customerCode: true } });
  const max = existing.reduce((m, c) => {
    const n = parseInt(c.customerCode ?? "0", 10);
    return isNaN(n) ? m : Math.max(m, n);
  }, 0);
  return String(max + 1);
}

export async function GET(req: NextRequest) {
  try {
    await requireAuth();
    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") ?? "";
    const page = parseInt(searchParams.get("page") ?? "1");
    const pageSize = parseInt(searchParams.get("pageSize") ?? "100");

    const where = search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" as const } },
            { phone: { contains: search } },
            { city: { contains: search, mode: "insensitive" as const } },
            { customerCode: { contains: search } },
          ],
        }
      : {};

    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.customer.count({ where }),
    ]);

    return NextResponse.json({ data: customers, total, page, pageSize });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuth();
    const body = await req.json();
    const data = customerSchema.parse(body);
    // Empty phone → null (avoids the unique constraint colliding on "")
    const phone = data.phone?.trim() ? data.phone.trim() : null;

    // Assign a sequential customer code. Retry on the rare unique collision
    // (two creates racing for the same number).
    let customer;
    for (let attempt = 0; attempt < 5; attempt++) {
      const customerCode = await nextCustomerCode();
      try {
        customer = await prisma.customer.create({ data: { ...data, phone, customerCode } });
        break;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (msg.includes("Unique constraint") || msg.includes("P2002")) continue;
        throw e;
      }
    }
    if (!customer) throw new Error("Could not allocate a customer code, please retry");

    return NextResponse.json({ data: customer }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
