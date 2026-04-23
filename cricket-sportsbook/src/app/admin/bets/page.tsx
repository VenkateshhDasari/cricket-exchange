"use client";

import { useEffect, useState } from "react";
import { clsx } from "clsx";

type AdminBet = {
  id: number;
  user: { email: string; firstName: string; lastName: string };
  selection: { name: string };
  market: { title: string; match: { homeTeam: { shortName: string }, awayTeam: { shortName: string } } };
  side: "BACK" | "LAY";
  stakeMinor: string;
  oddsDecimal: number;
  liabilityMinor: string;
  potentialReturnMinor: string;
  status: string;
  placedAt: string;
};

export default function AdminBetsPage() {
  const [bets, setBets] = useState<AdminBet[]>([]);
  const [status, setStatus] = useState<string>("");

  const load = () =>
    fetch(`/api/admin/bets${status ? `?status=${status}` : ""}`)
      .then((r) => r.json())
      .then((d) => setBets(d.bets ?? []));

  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [status]);

  return (
    <div>
      <div className="flex items-baseline justify-between mb-4">
        <h2 className="font-display text-3xl">Bets</h2>
        <select
          className="input-field"
          style={{ width: "auto" }}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="ACCEPTED">ACCEPTED</option>
          <option value="MATCHED">MATCHED</option>
          <option value="SETTLED_WON">SETTLED_WON</option>
          <option value="SETTLED_LOST">SETTLED_LOST</option>
          <option value="VOIDED">VOIDED</option>
        </select>
      </div>

      <div className="card overflow-hidden w-full">
        <div className="w-full overflow-x-auto">
          <table style={{ minWidth: "max-content", width: "100%" }}>
            <thead className="table-header sticky top-0 z-[1]">
              <tr>
                <th className="table-th whitespace-nowrap">#</th>
                <th className="table-th whitespace-nowrap">User</th>
                <th className="table-th whitespace-nowrap">Match</th>
                <th className="table-th whitespace-nowrap">Market</th>
                <th className="table-th whitespace-nowrap">Selection</th>
                <th className="table-th whitespace-nowrap">Side</th>
                <th className="table-th whitespace-nowrap">Odds</th>
                <th className="table-th whitespace-nowrap">Stake</th>
                <th className="table-th whitespace-nowrap">Liability</th>
                <th className="table-th whitespace-nowrap">Status</th>
                <th className="table-th whitespace-nowrap">When</th>
              </tr>
            </thead>
            <tbody>
              {bets.map((b) => (
                <tr key={b.id} className="table-row">
                  <td className="table-td font-mono-num">{b.id}</td>
                  <td className="table-td whitespace-nowrap">{b.user.firstName} {b.user.lastName}<div className="text-caption">{b.user.email}</div></td>
                  <td className="table-td whitespace-nowrap">{b.market.match.homeTeam.shortName} v {b.market.match.awayTeam.shortName}</td>
                  <td className="table-td">{b.market.title}</td>
                  <td className="table-td">{b.selection.name}</td>
                  <td className="table-td"><span className={clsx("badge", b.side === "BACK" ? "badge-info" : "badge-warning")}>{b.side}</span></td>
                  <td className="table-td font-mono-num">{b.oddsDecimal.toFixed(2)}</td>
                  <td className="table-td font-mono-num">{(Number(b.stakeMinor)/100).toFixed(2)} 🪙</td>
                  <td className="table-td font-mono-num">{(Number(b.liabilityMinor)/100).toFixed(2)} 🪙</td>
                  <td className="table-td">{b.status.replace(/_/g, " ")}</td>
                  <td className="table-td text-caption whitespace-nowrap">{new Date(b.placedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                </tr>
              ))}
              {bets.length === 0 && (
                <tr><td className="table-td" colSpan={11} style={{ textAlign: "center", color: "var(--text-secondary)" }}>No bets.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t" style={{ background: "var(--surface-low)", borderColor: "var(--border)" }}>
          <span className="text-sm" style={{ color: "var(--text-secondary)" }}>{bets.length} bets shown</span>
        </div>
      </div>
    </div>
  );
}
