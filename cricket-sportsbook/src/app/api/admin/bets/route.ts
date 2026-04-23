import { NextResponse } from "next/server";
import { db, jsonable } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export async function GET(req: Request) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");
    const where: any = {};
    if (status) where.status = status;
    const bets = await db.bet.findMany({
      where,
      orderBy: { placedAt: "desc" },
      take: 200,
      include: {
        user: { select: { email: true, firstName: true, lastName: true } },
        selection: true,
        market: { include: { match: { include: { homeTeam: true, awayTeam: true } } } }
      }
    });
    return NextResponse.json(jsonable({ bets }));
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: err?.status ?? 500 });
  }
}
