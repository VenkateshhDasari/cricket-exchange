"use client";

import { useEffect, useState } from "react";

type Dash = {
  users: number;
  openBets: number;
  settledBets: number;
  matchesInPlay: number;
  houseRevenueMinor: string;
  totalStake24h: string;
  openLiability: string;
};

export default function AdminDashboard() {
  const [d, setD] = useState<Dash | null>(null);

  useEffect(() => {
    fetch("/api/admin/dashboard").then((r) => r.json()).then(setD);
    const t = setInterval(() => {
      fetch("/api/admin/dashboard").then((r) => r.json()).then(setD);
    }, 5000);
    return () => clearInterval(t);
  }, []);

  const kpi = (label: string, value: string) => (
    <div className="card p-4">
      <div className="text-label">{label}</div>
      <div className="text-2xl font-mono-num font-semibold mt-1">{value}</div>
    </div>
  );

  const gbp = (m?: string) => m ? `${(Number(m) / 100).toLocaleString("en-GB", { maximumFractionDigits: 2 })} 🪙` : "0 🪙";

  return (
    <div className="flex flex-col gap-6">
      <h2 className="font-display text-3xl">Dashboard</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {kpi("Users", String(d?.users ?? 0))}
        {kpi("Live matches", String(d?.matchesInPlay ?? 0))}
        {kpi("Open bets", String(d?.openBets ?? 0))}
        {kpi("Settled bets", String(d?.settledBets ?? 0))}
        {kpi("Stake (24h)", gbp(d?.totalStake24h))}
        {kpi("Open liability", gbp(d?.openLiability))}
        {kpi("House revenue", gbp(d?.houseRevenueMinor))}
      </div>
      <div className="card p-4">
        <div className="text-heading mb-2">Quick links</div>
        <div className="flex gap-2 flex-wrap">
          <a href="/admin/matches" className="btn btn-secondary">Manage matches</a>
          <a href="/admin/bets" className="btn btn-secondary">Bet stream</a>
          <a href="/admin/users" className="btn btn-secondary">User search</a>
          <a href="/admin/audit" className="btn btn-secondary">Audit log</a>
        </div>
      </div>
    </div>
  );
}
