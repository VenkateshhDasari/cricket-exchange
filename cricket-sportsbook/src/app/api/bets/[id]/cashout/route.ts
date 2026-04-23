import { NextResponse } from "next/server";
import { jsonable } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { acceptCashout, computeOffer } from "@/lib/cashout";

// GET — returns current cashout offer (does not execute)
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { id } = await ctx.params;
  const offer = await computeOffer(Number(id), s.uid);
  if ("error" in offer) return NextResponse.json({ error: offer.error }, { status: 400 });
  return NextResponse.json(jsonable({ offer }));
}

// POST — accept cashout (execute)
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { id } = await ctx.params;
  const result = await acceptCashout(Number(id), s.uid);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, cashoutValueMinor: result.cashoutValueMinor });
}
