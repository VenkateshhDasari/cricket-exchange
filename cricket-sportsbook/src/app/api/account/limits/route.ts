import { NextResponse } from "next/server";
import { db, toMinor } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { daily, weekly, monthly, singleBet } = await req.json();
  const data: any = {};
  if (daily != null) data.dailyDepositLimit = toMinor(daily);
  if (weekly != null) data.weeklyDepositLimit = toMinor(weekly);
  if (monthly != null) data.monthlyDepositLimit = toMinor(monthly);
  if (singleBet != null) data.singleBetLimit = toMinor(singleBet);
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "no changes" }, { status: 400 });
  }
  // UK RG: raising limits should take effect 24h later. Lower limits apply immediately.
  // For demo simplicity we apply immediately and surface via RG event.
  await db.user.update({ where: { id: s.uid }, data });
  await db.rgEvent.create({
    data: {
      userId: s.uid,
      eventType: "limit_set",
      metadata: JSON.stringify(data)
    }
  });
  await audit({
    actorType: "USER",
    actorId: s.uid,
    action: "limits.updated",
    metadata: data
  });
  return NextResponse.json({ ok: true });
}
