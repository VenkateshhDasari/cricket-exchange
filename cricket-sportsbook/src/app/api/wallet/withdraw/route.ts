import { NextResponse } from "next/server";
import { toMinor } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { mockWithdraw } from "@/lib/wallet";

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  try {
    const { amount } = await req.json();
    const intent = await mockWithdraw(s.uid, toMinor(amount));
    return NextResponse.json({ ok: true, intentId: intent.id });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? "failed" }, { status: 400 });
  }
}
