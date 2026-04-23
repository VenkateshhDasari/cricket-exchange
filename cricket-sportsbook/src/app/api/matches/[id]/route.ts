import { NextResponse } from "next/server";
import { db, jsonable } from "@/lib/db";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const matchId = Number(id);
  if (!Number.isFinite(matchId)) return NextResponse.json({ error: "invalid id" }, { status: 400 });

  const match = await db.match.findUnique({
    where: { id: matchId },
    include: {
      homeTeam: true,
      awayTeam: true,
      markets: {
        include: { selections: { orderBy: { sortOrder: "asc" } } },
        orderBy: { displayOrder: "asc" }
      }
    }
  });
  if (!match) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(jsonable({ match }));
}
