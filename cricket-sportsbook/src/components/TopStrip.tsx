"use client";

import { useEffect, useState } from "react";

type MeResponse = {
  user: { id: number; email: string; firstName: string; role: string } | null;
  balanceMinor: string;
};

export default function TopStrip() {
  const [me, setMe] = useState<MeResponse | null>(null);

  async function load() {
    const r = await fetch("/api/me");
    const d = await r.json();
    setMe(d);
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);

  const [exposure, setExposure] = useState(0);
  const balance = me ? Number(me.balanceMinor) / 100 : 0;

  useEffect(() => {
    async function load() {
      const r = await fetch("/api/wallet");
      if (!r.ok) return;
      const d = await r.json();
      const locked = Number(d.balances?.user_locked ?? "0") / 100;
      setExposure(locked);
    }
    if (me?.user) load();
  }, [me?.user?.id]);

  return (
    <div className="topstrip">
      <div>
        <span className="topstrip-balance-label">Coins :</span>
        <span className="topstrip-balance-value font-mono-num">
          {balance.toLocaleString("en-GB", { maximumFractionDigits: 2 })}
        </span>
        <span style={{ marginLeft: 4, fontSize: "0.7rem", color: "var(--text-muted)" }}>🪙</span>
      </div>
      {me?.user ? (
        <div style={{ color: "var(--text-secondary)", fontSize: "0.78rem" }}>
          Welcome, <strong style={{ color: "var(--text)" }}>{me.user.firstName}</strong>
        </div>
      ) : null}
      <div>
        <span className="topstrip-exp-label">Exposure :</span>
        <span className="topstrip-exp-value font-mono-num">
          {exposure.toLocaleString("en-GB", { maximumFractionDigits: 2 })}
        </span>
      </div>
    </div>
  );
}
