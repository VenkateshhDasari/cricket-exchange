import { NextResponse } from "next/server";
import { toMinor } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { mockDeposit } from "@/lib/wallet";

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  try {
    const { amount, method = "mock_card" } = await req.json();
    if (!amount || Number(amount) <= 0) {
      return NextResponse.json({ error: "invalid amount" }, { status: 400 });
    }
    const intent = await mockDeposit(s.uid, toMinor(amount), method);
    return NextResponse.json({ ok: true, intentId: intent.id });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? "failed" }, { status: 400 });
  }
}
