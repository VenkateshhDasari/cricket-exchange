import { db } from "@/lib/db";
import LobbyClient from "@/components/LobbyClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const matches = await db.match.findMany({
    where: { status: { in: ["IN_PLAY", "SCHEDULED"] } },
    include: {
      homeTeam: true,
      awayTeam: true,
      markets: {
        where: {
          status: { in: ["OPEN", "SUSPENDED"] },
          marketType: { in: ["match_odds", "bookmaker"] }
        },
        include: { selections: { orderBy: { sortOrder: "asc" } } },
        orderBy: { displayOrder: "asc" }
      }
    },
    orderBy: [{ status: "asc" }, { startsAt: "asc" }]
  });

  const serialised = matches.map((m) => ({
    id: m.id,
    format: m.format,
    competition: m.competition,
    startsAt: m.startsAt.toISOString(),
    status: m.status,
    scoreHome: m.scoreHome,
    scoreAway: m.scoreAway,
    homeTeam: m.homeTeam,
    awayTeam: m.awayTeam,
    markets: m.markets.map((mk) => ({
      id: mk.id,
      marketType: mk.marketType,
      title: mk.title,
      status: mk.status,
      selections: mk.selections.map((s) => ({
        id: s.id,
        name: s.name,
        backOdds: s.backOdds,
        layOdds: s.layOdds,
        backVolumeMinor: s.backVolumeMinor ? s.backVolumeMinor.toString() : null,
        layVolumeMinor: s.layVolumeMinor ? s.layVolumeMinor.toString() : null,
        status: s.status
      }))
    }))
  }));

  return <LobbyClient matches={serialised} />;
}
