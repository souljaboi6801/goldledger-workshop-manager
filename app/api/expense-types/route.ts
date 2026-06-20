import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const expenseTypeSchema = z.object({
  name: z.string().min(1),
});

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
}

export async function GET() {
  try {
    await requireAuth();
    const types = await prisma.expenseType.findMany({ orderBy: { name: "asc" } });
    return NextResponse.json({ data: types });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuth();
    const body = await req.json();
    const data = expenseTypeSchema.parse(body);
    // Idempotent: name is unique — reuse an existing type so inline-create from the
    // Expense form never errors on a duplicate.
    const type = await prisma.expenseType.upsert({
      where: { name: data.name },
      update: {},
      create: data,
    });
    return NextResponse.json({ data: type }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
