import { notFound } from "next/navigation";
import { db, jsonable } from "@/lib/db";
import MarketAdminControls from "./MarketAdminControls";

export const dynamic = "force-dynamic";

export default async function AdminMatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const match = await db.match.findUnique({
    where: { id: Number(id) },
    include: {
      homeTeam: true,
      awayTeam: true,
      markets: {
        include: {
          selections: { orderBy: { sortOrder: "asc" } },
          _count: { select: { bets: true } }
        },
        orderBy: { displayOrder: "asc" }
      }
    }
  });
  if (!match) notFound();
  const json = jsonable(match);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-3xl">
          {match.homeTeam.flag} {match.homeTeam.name} vs {match.awayTeam.name} {match.awayTeam.flag}
        </h2>
        <div className="text-caption">{match.competition} · {match.format} · {match.status}</div>
      </div>

      <div className="card p-4 flex flex-col gap-4">
        <div className="text-heading">Markets ({match.markets.length})</div>
        {match.markets.map((m) => (
          <div key={m.id} className="card p-3" style={{ background: "var(--surface-low)" }}>
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <div className="font-semibold">{m.title}</div>
                <div className="text-caption">{m.marketType} · status {m.status} · {m._count.bets} bet{m._count.bets === 1 ? "" : "s"}</div>
              </div>
              <MarketAdminControls marketId={m.id} status={m.status} selections={json.markets.find((x: any) => x.id === m.id)?.selections ?? []} />
            </div>
          </div>
        ))}
        {match.markets.length === 0 && (
          <div className="text-caption">No markets.</div>
        )}
      </div>
    </div>
  );
}
