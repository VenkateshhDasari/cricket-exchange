import { NextResponse } from "next/server";
import { db, jsonable } from "@/lib/db";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status"); // IN_PLAY | SCHEDULED | COMPLETED
  const matches = await db.match.findMany({
    where: status ? { status } : undefined,
    include: {
      homeTeam: true,
      awayTeam: true,
      markets: {
        where: { status: "OPEN" },
        select: { id: true, marketType: true, title: true }
      }
    },
    orderBy: [{ status: "asc" }, { startsAt: "asc" }]
  });
  return NextResponse.json(jsonable({ matches }));
}
