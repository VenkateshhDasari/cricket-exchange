"use client";

import { useEffect, useState } from "react";
import { clsx } from "clsx";
import Link from "next/link";

type Bet = {
  id: number;
  side: "BACK" | "LAY";
  stakeMinor: string;
  oddsDecimal: number;
  potentialReturnMinor: string;
  liabilityMinor: string;
  status: string;
  placedAt: string;
  selection: { name: string };
  market: {
    id: number;
    title: string;
    match: {
      id: number;
      homeTeam: { shortName: string };
      awayTeam: { shortName: string };
    };
  };
};

export default function MyBetsPage() {
  const [tab, setTab] = useState<"open" | "settled">("open");
  const [bets, setBets] = useState<Bet[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/bets?status=${tab}`)
      .then((r) => r.json())
      .then((d) => setBets(d.bets ?? []))
      .finally(() => setLoading(false));
  }, [tab]);

  return (
    <div>
      <h2 className="font-display text-3xl mb-4">My Bets</h2>
      <div className="flex gap-1 mb-4">
        {(["open", "settled"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={clsx("nav-link", tab === t && "active")}
          >
            {t === "open" ? "Open" : "Settled"}
          </button>
        ))}
      </div>

      <div className="card overflow-hidden w-full">
        <div className="w-full overflow-x-auto">
          <table style={{ minWidth: "max-content", width: "100%" }}>
            <thead className="table-header sticky top-0 z-[1]">
              <tr>
                <th className="table-th whitespace-nowrap">Match</th>
                <th className="table-th whitespace-nowrap">Market</th>
                <th className="table-th whitespace-nowrap">Selection</th>
                <th className="table-th whitespace-nowrap">Side</th>
                <th className="table-th whitespace-nowrap">Odds</th>
                <th className="table-th whitespace-nowrap">Stake</th>
                <th className="table-th whitespace-nowrap">Liability</th>
                <th className="table-th whitespace-nowrap">Return</th>
                <th className="table-th whitespace-nowrap">Status</th>
                <th className="table-th whitespace-nowrap">Placed</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td className="table-td" colSpan={10} style={{ textAlign: "center", color: "var(--text-secondary)" }}>Loading…</td></tr>
              )}
              {!loading && bets.length === 0 && (
                <tr><td className="table-td" colSpan={10} style={{ textAlign: "center", color: "var(--text-secondary)" }}>No bets yet.</td></tr>
              )}
              {bets.map((b) => (
                <tr key={b.id} className="table-row">
                  <td className="table-td whitespace-nowrap">
                    <Link href={`/match/${b.market.match.id}`} className="hover:underline">
                      {b.market.match.homeTeam.shortName} v {b.market.match.awayTeam.shortName}
                    </Link>
                  </td>
                  <td className="table-td">{b.market.title}</td>
                  <td className="table-td">{b.selection.name}</td>
                  <td className="table-td">
                    <span className={clsx("badge", b.side === "BACK" ? "badge-info" : "badge-warning")}>
                      {b.side}
                    </span>
                  </td>
                  <td className="table-td font-mono-num">{b.oddsDecimal.toFixed(2)}</td>
                  <td className="table-td font-mono-num">{(Number(b.stakeMinor)/100).toFixed(2)} 🪙</td>
                  <td className="table-td font-mono-num">{(Number(b.liabilityMinor)/100).toFixed(2)} 🪙</td>
                  <td className="table-td font-mono-num">{(Number(b.potentialReturnMinor)/100).toFixed(2)} 🪙</td>
                  <td className="table-td">
                    <StatusBadge status={b.status} />
                  </td>
                  <td className="table-td whitespace-nowrap text-caption">
                    {new Date(b.placedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t" style={{ background: "var(--surface-low)", borderColor: "var(--border)" }}>
          <span className="text-sm" style={{ color: "var(--text-secondary)" }}>{bets.length} bet{bets.length === 1 ? "" : "s"}</span>
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    ACCEPTED: "badge-info",
    MATCHED: "badge-info",
    SETTLED_WON: "badge-success",
    SETTLED_LOST: "badge-danger",
    VOIDED: "badge-warning",
    CASHED_OUT: "badge-warning"
  };
  return <span className={clsx("badge", map[status] ?? "badge-info")}>{status.replace(/_/g, " ")}</span>;
}
