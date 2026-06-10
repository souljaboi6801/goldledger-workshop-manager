import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const customerSchema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().min(10, "Valid phone number required"),
  city: z.string().optional(),
  idProofType: z.string().optional(),
  idProofNumber: z.string().optional(),
  address: z.string().optional(),
  customerId: z.string().optional(),
});

/** "C" + last 4 digits of timestamp + 2 random alphanumerics, e.g. "C8472KX" */
function generateCustomerId() {
  return (
    "C" +
    Date.now().toString().slice(-4) +
    Math.random().toString(36).substring(2, 4).toUpperCase()
  );
}

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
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
    const { customerId, ...data } = customerSchema.parse(body);

    // Use the client-supplied id if given; otherwise generate one.
    // Regenerate until the id is unique to avoid collisions.
    let id = customerId && customerId.trim() ? customerId.trim() : generateCustomerId();
    while (await prisma.customer.findUnique({ where: { id } })) {
      id = generateCustomerId();
    }

    const customer = await prisma.customer.create({ data: { id, ...data } });
    return NextResponse.json({ data: customer }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
