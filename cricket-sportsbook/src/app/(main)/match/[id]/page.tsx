import { notFound } from "next/navigation";
import { db, jsonable } from "@/lib/db";
import MatchDetailClient from "@/components/MatchDetailClient";

export const dynamic = "force-dynamic";

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const matchId = Number(id);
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
  if (!match) notFound();
  return <MatchDetailClient initial={jsonable(match)} />;
}
