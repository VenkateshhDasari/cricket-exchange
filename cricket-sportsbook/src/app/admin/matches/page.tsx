import Link from "next/link";
import { db } from "@/lib/db";
import MatchStatusControl from "./MatchStatusControl";

export const dynamic = "force-dynamic";

export default async function AdminMatchesPage() {
  const matches = await db.match.findMany({
    include: {
      homeTeam: true,
      awayTeam: true,
      _count: { select: { markets: true, bets: true } }
    },
    orderBy: [{ status: "asc" }, { startsAt: "asc" }]
  });

  return (
    <div>
      <h2 className="font-display text-3xl mb-4">Matches</h2>
      <div className="card overflow-hidden w-full">
        <div className="w-full overflow-x-auto">
          <table style={{ minWidth: "max-content", width: "100%" }}>
            <thead className="table-header sticky top-0 z-[1]">
              <tr>
                <th className="table-th whitespace-nowrap">ID</th>
                <th className="table-th whitespace-nowrap">Format</th>
                <th className="table-th whitespace-nowrap">Competition</th>
                <th className="table-th whitespace-nowrap">Match</th>
                <th className="table-th whitespace-nowrap">Starts</th>
                <th className="table-th whitespace-nowrap">Markets</th>
                <th className="table-th whitespace-nowrap">Bets</th>
                <th className="table-th whitespace-nowrap">Status</th>
                <th className="table-th whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((m) => (
                <tr key={m.id} className="table-row">
                  <td className="table-td font-mono-num">#{m.id}</td>
                  <td className="table-td">{m.format}</td>
                  <td className="table-td">{m.competition}</td>
                  <td className="table-td whitespace-nowrap">
                    <Link href={`/admin/matches/${m.id}`} className="hover:underline">
                      {m.homeTeam.shortName} vs {m.awayTeam.shortName}
                    </Link>
                  </td>
                  <td className="table-td text-caption whitespace-nowrap">{new Date(m.startsAt).toLocaleString("en-GB")}</td>
                  <td className="table-td font-mono-num">{m._count.markets}</td>
                  <td className="table-td font-mono-num">{m._count.bets}</td>
                  <td className="table-td"><StatusPill s={m.status} /></td>
                  <td className="table-td"><MatchStatusControl id={m.id} current={m.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t" style={{ background: "var(--surface-low)", borderColor: "var(--border)" }}>
          <span className="text-sm" style={{ color: "var(--text-secondary)" }}>{matches.length} matches</span>
        </div>
      </div>
    </div>
  );
}

function StatusPill({ s }: { s: string }) {
  const map: Record<string, string> = {
    IN_PLAY: "badge-danger",
    SCHEDULED: "badge-info",
    COMPLETED: "badge-success",
    ABANDONED: "badge-warning",
    VOID: "badge-warning"
  };
  return <span className={`badge ${map[s] ?? "badge-info"}`}>{s}</span>;
}
