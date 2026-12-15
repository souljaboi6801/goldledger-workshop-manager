import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const rateSchema = z.object({
  karat: z.string().min(1),
  ratePerGram: z.number().positive(),
});

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
}

export async function GET() {
  try {
    await requireAuth();
    const rates = await prisma.goldRate.findMany({ orderBy: { updatedAt: "desc" } });
    return NextResponse.json({ data: rates });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuth();
    const body = await req.json();
    const data = rateSchema.parse(body);
    const rate = await prisma.goldRate.create({ data });
    // Also record in history for the trend graph.
    await prisma.goldRateHistory.create({
      data: { karat: data.karat, rate: data.ratePerGram, source: "manual" },
    });
    return NextResponse.json({ data: rate }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}

export async function GET_LATEST() {
  try {
    await requireAuth();
    const rates = await prisma.goldRate.groupBy({
      by: ["karat"],
      _max: { updatedAt: true },
    });
    return NextResponse.json({ data: rates });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
