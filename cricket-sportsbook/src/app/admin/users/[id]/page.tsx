"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { clsx } from "clsx";

type UserHistory = {
  user: {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
    kycStatus: string;
    status: string;
    createdAt: string;
    accounts: Array<{ accountType: string; balanceMinor: string; currency: string }>;
    _count: { bets: number };
  };
  transactions: Array<{
    id: number;
    txId: number;
    txType: string;
    accountType: string;
    amountMinor: string;
    currency: string;
    createdAt: string;
    referenceType: string | null;
    referenceId: number | null;
  }>;
  bets: Array<{
    id: number;
    side: string;
    stakeMinor: string;
    oddsDecimal: number;
    liabilityMinor: string;
    potentialReturnMinor: string;
    status: string;
    placedAt: string;
    settledAt: string | null;
    selection: { name: string };
    market: {
      title: string;
      match: { homeTeam: { shortName: string }; awayTeam: { shortName: string } };
    };
  }>;
  rgEvents: Array<{ id: number; eventType: string; metadata: string; createdAt: string }>;
  auditEvents: Array<{ id: number; action: string; metadata: string; createdAt: string; actorType: string }>;
};

const TX_LABEL: Record<string, string> = {
  admin_grant: "Admin credited coins",
  admin_debit: "Admin debited coins",
  bet_place: "Bet placed (liability held)",
  bet_settle_win: "Bet won",
  bet_settle_loss: "Bet lost",
  refund: "Bet refunded",
  adjust_manual: "Manual adjustment",
  deposit: "Deposit",
  withdrawal: "Withdrawal"
};

export default function AdminUserHistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<UserHistory | null>(null);
  const [tab, setTab] = useState<"txns" | "bets" | "rg" | "audit">("txns");

  const load = () =>
    fetch(`/api/admin/users/${id}/history`)
      .then((r) => r.json())
      .then(setData);
  useEffect(() => { load(); }, [id]);

  async function grant(sign: 1 | -1) {
    const amt = Number(prompt(sign > 0 ? "Credit how many coins?" : "Debit how many coins?") ?? "0");
    if (!amt) return;
    const reason = prompt("Reason?") ?? "";
    const res = await fetch(`/api/admin/users/${id}/grant`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: sign * amt, reason })
    });
    if (!res.ok) return toast.error((await res.json()).error ?? "failed");
    toast.success("ok");
    load();
  }

  if (!data) return <div style={{ padding: "1rem" }}>Loading…</div>;
  const u = data.user;
  const main = u.accounts.find((a) => a.accountType === "user_main");
  const locked = u.accounts.find((a) => a.accountType === "user_locked");
  const bonus = u.accounts.find((a) => a.accountType === "user_bonus");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Link href="/admin/users" className="btn btn-sm btn-ghost">← Users</Link>
        <div style={{ fontFamily: "Instrument Serif, serif", fontSize: "1.8rem" }}>
          {u.firstName} {u.lastName}
        </div>
        <span className="text-caption">· {u.email}</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        <StatCard label="Available" value={`${(Number(main?.balanceMinor ?? "0") / 100).toFixed(2)} 🪙`} />
        <StatCard label="In open bets" value={`${(Number(locked?.balanceMinor ?? "0") / 100).toFixed(2)} 🪙`} />
        <StatCard label="Bonus" value={`${(Number(bonus?.balanceMinor ?? "0") / 100).toFixed(2)} 🪙`} />
        <StatCard label="Total bets" value={u._count.bets.toLocaleString()} />
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button className="btn btn-accent" onClick={() => grant(1)}>+ Credit coins</button>
        <button className="btn btn-secondary" onClick={() => grant(-1)}>− Debit coins</button>
      </div>

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ display: "flex", gap: 0, background: "var(--surface-low)", borderBottom: "1px solid var(--border)" }}>
          {[
            { k: "txns", label: `Transactions (${data.transactions.filter(t => t.accountType === "user_main").length})` },
            { k: "bets", label: `Bets (${data.bets.length})` },
            { k: "rg", label: `RG Events (${data.rgEvents.length})` },
            { k: "audit", label: `Audit (${data.auditEvents.length})` }
          ].map(({ k, label }) => (
            <button
              key={k}
              onClick={() => setTab(k as any)}
              className={clsx("right-pane-tab", tab === k && "active")}
              style={{ textTransform: "uppercase" }}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ overflowX: "auto" }}>
          {tab === "txns" && (() => {
            // group user_main entries by txId
            const grouped = new Map<number, { id: number; txType: string; amount: number; createdAt: string; referenceType: string | null; referenceId: number | null }>();
            for (const e of data.transactions) {
              if (e.accountType !== "user_main") continue;
              const prev = grouped.get(e.txId);
              const v = Number(e.amountMinor) / 100;
              if (prev) prev.amount += v;
              else grouped.set(e.txId, { id: e.txId, txType: e.txType, amount: v, createdAt: e.createdAt, referenceType: e.referenceType, referenceId: e.referenceId });
            }
            const rows = Array.from(grouped.values()).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
            return (
              <table className="ctable" style={{ width: "100%" }}>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Type</th>
                    <th>Reference</th>
                    <th style={{ textAlign: "right" }}>Amount (main)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const v = r.amount;
                    return (
                      <tr key={r.id}>
                        <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                          {new Date(r.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td>{TX_LABEL[r.txType] ?? r.txType}</td>
                        <td style={{ color: "var(--text-muted)" }}>{r.referenceType ? `${r.referenceType} #${r.referenceId}` : "—"}</td>
                        <td className="font-mono-num" style={{ textAlign: "right", fontWeight: 700, color: v >= 0 ? "var(--success)" : "var(--danger)" }}>
                          {v >= 0 ? "+" : ""}{v.toFixed(2)} 🪙
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.5rem" }}>No transactions.</td></tr>
                  )}
                </tbody>
              </table>
            );
          })()}

          {tab === "bets" && (
            <table className="ctable" style={{ width: "100%" }}>
              <thead>
                <tr>
                  <th>Placed</th>
                  <th>Match</th>
                  <th>Market</th>
                  <th>Selection</th>
                  <th>Side</th>
                  <th>Odds</th>
                  <th style={{ textAlign: "right" }}>Stake</th>
                  <th style={{ textAlign: "right" }}>Liability</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.bets.map((b) => (
                  <tr key={b.id}>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(b.placedAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{b.market.match.homeTeam.shortName} v {b.market.match.awayTeam.shortName}</td>
                    <td>{b.market.title}</td>
                    <td>{b.selection.name}</td>
                    <td><span className={clsx("badge", b.side === "BACK" ? "badge-info" : "badge-warning")}>{b.side}</span></td>
                    <td className="font-mono-num">{b.oddsDecimal.toFixed(2)}</td>
                    <td className="font-mono-num" style={{ textAlign: "right" }}>{(Number(b.stakeMinor) / 100).toFixed(2)} 🪙</td>
                    <td className="font-mono-num" style={{ textAlign: "right" }}>{(Number(b.liabilityMinor) / 100).toFixed(2)} 🪙</td>
                    <td>{b.status.replace(/_/g, " ")}</td>
                  </tr>
                ))}
                {data.bets.length === 0 && (
                  <tr><td colSpan={9} style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.5rem" }}>No bets.</td></tr>
                )}
              </tbody>
            </table>
          )}

          {tab === "rg" && (
            <table className="ctable" style={{ width: "100%" }}>
              <thead><tr><th>When</th><th>Event</th><th>Metadata</th></tr></thead>
              <tbody>
                {data.rgEvents.map((e) => (
                  <tr key={e.id}>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>{new Date(e.createdAt).toLocaleString("en-GB")}</td>
                    <td>{e.eventType}</td>
                    <td style={{ fontFamily: "monospace", fontSize: "0.72rem", color: "var(--text-muted)" }}>{e.metadata}</td>
                  </tr>
                ))}
                {data.rgEvents.length === 0 && (
                  <tr><td colSpan={3} style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.5rem" }}>No RG events.</td></tr>
                )}
              </tbody>
            </table>
          )}

          {tab === "audit" && (
            <table className="ctable" style={{ width: "100%" }}>
              <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Metadata</th></tr></thead>
              <tbody>
                {data.auditEvents.map((e) => (
                  <tr key={e.id}>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>{new Date(e.createdAt).toLocaleString("en-GB")}</td>
                    <td>{e.actorType}</td>
                    <td style={{ fontFamily: "monospace", fontSize: "0.75rem" }}>{e.action}</td>
                    <td style={{ fontFamily: "monospace", fontSize: "0.72rem", color: "var(--text-muted)", maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis" }}>{e.metadata}</td>
                  </tr>
                ))}
                {data.auditEvents.length === 0 && (
                  <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--text-muted)", padding: "1.5rem" }}>No audit events.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="card" style={{ padding: "0.75rem 1rem" }}>
      <div className="text-label">{label}</div>
      <div className="font-mono-num" style={{ fontSize: "1.35rem", fontWeight: 700, marginTop: 2 }}>{value}</div>
    </div>
  );
}
