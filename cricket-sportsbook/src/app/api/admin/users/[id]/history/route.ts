import { NextResponse } from "next/server";
import { db, jsonable } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { listTransactions } from "@/lib/wallet";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await ctx.params;
    const userId = Number(id);

    const user = await db.user.findUnique({
      where: { id: userId },
      include: {
        accounts: true,
        _count: { select: { bets: true } }
      }
    });
    if (!user) return NextResponse.json({ error: "user not found" }, { status: 404 });

    const transactions = await listTransactions(userId, 200);
    const bets = await db.bet.findMany({
      where: { userId },
      orderBy: { placedAt: "desc" },
      take: 100,
      include: {
        selection: { select: { name: true } },
        market: {
          select: {
            title: true,
            match: { select: { homeTeam: { select: { shortName: true } }, awayTeam: { select: { shortName: true } } } }
          }
        }
      }
    });
    const rgEvents = await db.rgEvent.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50
    });
    const auditEvents = await db.auditEvent.findMany({
      where: {
        OR: [
          { actorId: userId },
          { subjectType: "user", subjectId: userId }
        ]
      },
      orderBy: { createdAt: "desc" },
      take: 50
    });

    return NextResponse.json(
      jsonable({
        user: {
          ...user,
          accounts: user.accounts.map((a) => ({ ...a, balanceMinor: a.balanceMinor.toString() }))
        },
        transactions,
        bets,
        rgEvents,
        auditEvents
      })
    );
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: err?.status ?? 500 });
  }
}
