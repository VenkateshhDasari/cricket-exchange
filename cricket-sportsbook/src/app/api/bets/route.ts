import { NextResponse } from "next/server";
import { db, jsonable, toMinor } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { placeBet } from "@/lib/betEngine";

export async function POST(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const body = await req.json();
  const { marketId, selectionId, side, stake, odds, idempotencyKey } = body;
  if (!marketId || !selectionId || !side || stake == null || odds == null) {
    return NextResponse.json({ error: "missing fields" }, { status: 400 });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? undefined;

  const result = await placeBet({
    userId: s.uid,
    marketId: Number(marketId),
    selectionId: Number(selectionId),
    side,
    stakeMinor: toMinor(stake),
    oddsDecimal: Number(odds),
    idempotencyKey: idempotencyKey ?? `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    clientIp: ip
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json(jsonable(result));
}

export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status"); // open | settled
  const where: any = { userId: s.uid };
  if (status === "open") where.status = { in: ["ACCEPTED", "MATCHED"] };
  if (status === "settled") where.status = { in: ["SETTLED_WON", "SETTLED_LOST", "VOIDED", "CASHED_OUT"] };

  const bets = await db.bet.findMany({
    where,
    include: {
      selection: true,
      market: { include: { match: { include: { homeTeam: true, awayTeam: true } } } }
    },
    orderBy: { placedAt: "desc" },
    take: 100
  });
  return NextResponse.json(jsonable({ bets }));
}
