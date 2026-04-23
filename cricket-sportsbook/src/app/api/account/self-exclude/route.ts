import { NextResponse } from "next/server";
import { getSession, clearSessionCookie } from "@/lib/auth";
import { recordSelfExclusion } from "@/lib/compliance";

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { durationDays } = await req.json();
  const days = Math.min(Math.max(Number(durationDays) || 30, 1), 365 * 5);
  await recordSelfExclusion(s.uid, days, "SELF");
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
