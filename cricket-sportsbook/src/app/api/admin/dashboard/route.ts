import { NextResponse } from "next/server";
import { db, jsonable } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export async function GET() {
  try {
    await requireAdmin();
    const [users, openBets, settledBets, matches, houseRev] = await Promise.all([
      db.user.count(),
      db.bet.count({ where: { status: { in: ["ACCEPTED", "MATCHED"] } } }),
      db.bet.count({ where: { status: { in: ["SETTLED_WON", "SETTLED_LOST"] } } }),
      db.match.count({ where: { status: "IN_PLAY" } }),
      db.account.findFirst({ where: { userId: null, accountType: "house_revenue" } })
    ]);

    const totalStakeAgg = await db.bet.aggregate({
      _sum: { stakeMinor: true },
      where: { placedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } }
    });
    const openLiabilityAgg = await db.bet.aggregate({
      _sum: { liabilityMinor: true },
      where: { status: { in: ["ACCEPTED", "MATCHED"] } }
    });

    return NextResponse.json(
      jsonable({
        users,
        openBets,
        settledBets,
        matchesInPlay: matches,
        houseRevenueMinor: (houseRev?.balanceMinor ?? 0n).toString(),
        totalStake24h: (totalStakeAgg._sum.stakeMinor ?? 0n).toString(),
        openLiability: (openLiabilityAgg._sum.liabilityMinor ?? 0n).toString()
      })
    );
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: err?.status ?? 500 });
  }
}
