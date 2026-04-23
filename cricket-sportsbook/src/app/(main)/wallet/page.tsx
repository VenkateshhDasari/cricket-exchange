"use client";

import { useEffect, useState } from "react";
import { clsx } from "clsx";

type Wallet = {
  balances: Record<string, string>;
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
};

const TX_LABEL: Record<string, string> = {
  admin_grant: "Admin credited coins",
  admin_debit: "Admin debited coins",
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  bet_place: "Bet placed (liability held)",
  bet_settle_win: "Bet won",
  bet_settle_loss: "Bet lost",
  refund: "Bet refunded",
  adjust_manual: "Manual adjustment",
  bonus_grant: "Bonus credited"
};

export default function WalletPage() {
  const [wallet, setWallet] = useState<Wallet | null>(null);

  const load = () => fetch("/api/wallet").then((r) => r.json()).then(setWallet);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);

  const main = Number(wallet?.balances.user_main ?? "0") / 100;
  const locked = Number(wallet?.balances.user_locked ?? "0") / 100;
  const bonus = Number(wallet?.balances.user_bonus ?? "0") / 100;

  // Group user_main entries by tx so bet_settle_win (refund + profit) appears
  // as a single aggregated row.
  const rowsByTx = new Map<
    number,
    {
      id: number;
      txType: string;
      amount: number;
      createdAt: string;
      referenceType: string | null;
      referenceId: number | null;
    }
  >();
  for (const e of wallet?.transactions ?? []) {
    if (e.accountType !== "user_main") continue;
    const prev = rowsByTx.get(e.txId);
    const amt = Number(e.amountMinor) / 100;
    if (prev) {
      prev.amount += amt;
    } else {
      rowsByTx.set(e.txId, {
        id: e.txId,
        txType: e.txType,
        amount: amt,
        createdAt: e.createdAt,
        referenceType: e.referenceType,
        referenceId: e.referenceId
      });
    }
  }
  const rows = Array.from(rowsByTx.values()).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontFamily: "Instrument Serif, serif", fontSize: "1.8rem", color: "var(--ink)" }}>
        My Coins
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        <StatCard label="Available balance" value={`${main.toLocaleString("en-GB", { maximumFractionDigits: 2 })} 🪙`} />
        <StatCard label="In open bets (locked)" value={`${locked.toLocaleString("en-GB", { maximumFractionDigits: 2 })} 🪙`} sub="Released when bets settle" />
        <StatCard label="Bonus pool" value={`${bonus.toLocaleString("en-GB", { maximumFractionDigits: 2 })} 🪙`} />
      </div>

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <div className="section-header" style={{ borderRadius: 0 }}>
          <span>Transaction History</span>
          <span className="section-header-right" style={{ opacity: 0.8 }}>{rows.length} entries</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="ctable" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>When</th>
                <th>Type</th>
                <th>Reference</th>
                <th style={{ textAlign: "right" }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr><td colSpan={4} style={{ textAlign: "center", padding: "1.5rem", color: "var(--text-muted)" }}>
                  No transactions yet. An admin can credit you coins to start betting.
                </td></tr>
              )}
              {rows.map((r) => {
                const v = r.amount;
                const isCredit = v >= 0;
                return (
                  <tr key={r.id}>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {new Date(r.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td>{TX_LABEL[r.txType] ?? r.txType.replace(/_/g, " ")}</td>
                    <td style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                      {r.referenceType ? `${r.referenceType} #${r.referenceId}` : "—"}
                    </td>
                    <td className={clsx("font-mono-num")} style={{ fontWeight: 700, textAlign: "right", color: isCredit ? "var(--success)" : "var(--danger)" }}>
                      {isCredit ? "+" : ""}{v.toFixed(2)} 🪙
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ padding: "1rem" }}>
        <div className="text-heading">How coins work</div>
        <p className="text-body" style={{ color: "var(--text-secondary)", margin: "0.5rem 0 0" }}>
          Coins are test play-money. An admin credits your account on request. When you place a bet the liability is
          moved from your available balance to the &quot;in open bets&quot; column; when the market settles it moves to
          your main balance (if you won) or to the house (if you lost). Every movement is recorded here so you can
          audit your balance.
        </p>
      </div>
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card" style={{ padding: "0.75rem 1rem" }}>
      <div className="text-label">{label}</div>
      <div className="font-mono-num" style={{ fontSize: "1.5rem", fontWeight: 700, marginTop: 2 }}>{value}</div>
      {sub && <div className="text-caption" style={{ marginTop: 2 }}>{sub}</div>}
    </div>
  );
}
