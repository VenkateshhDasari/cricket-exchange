"use client";

import { useState } from "react";
import { useBetSlip } from "@/store/betSlip";
import { toast } from "sonner";
import { X } from "lucide-react";

const FAST_STAKES = [10, 50, 100, 500, 1000, 5000];

export default function BetSlip({ onPlaced }: { onPlaced?: () => void }) {
  const entry = useBetSlip((s) => s.entry);
  const update = useBetSlip((s) => s.update);
  const clear = useBetSlip((s) => s.clear);
  const [placing, setPlacing] = useState(false);

  if (!entry) return null;

  const liability =
    entry.side === "BACK" ? entry.stake : entry.stake * (entry.odds - 1);
  const potentialProfit =
    entry.side === "BACK" ? entry.stake * (entry.odds - 1) : entry.stake;

  async function place() {
    if (!entry) return;
    if (entry.stake <= 0) return toast.error("Enter a stake");
    setPlacing(true);
    try {
      const res = await fetch("/api/bets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marketId: entry.marketId,
          selectionId: entry.selectionId,
          side: entry.side,
          stake: entry.stake,
          odds: entry.odds,
          idempotencyKey: `bet_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
        })
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data?.error?.message ?? data?.error ?? "bet rejected";
        if (data?.error?.code === "ODDS_CHANGED") {
          const newOdds = data.error.currentOdds;
          update({ odds: newOdds });
          toast.warning(`Odds moved to ${newOdds.toFixed(2)} — confirm again`);
        } else {
          toast.error(msg);
        }
        return;
      }
      toast.success(`Bet placed @ ${entry.odds.toFixed(2)} — stake ${entry.stake.toFixed(2)} coins`);
      clear();
      onPlaced?.();
    } catch (err: any) {
      toast.error(err?.message ?? "bet failed");
    } finally {
      setPlacing(false);
    }
  }

  return (
    <div className={`betslip-panel ${entry.side === "BACK" ? "back-side" : "lay-side"}`}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className={`betslip-side-pill ${entry.side === "BACK" ? "back" : "lay"}`}>
            {entry.side}
          </span>
          <span style={{ fontWeight: 700 }}>{entry.selectionName}</span>
          <span className="text-caption">· {entry.marketTitle}</span>
        </div>
        <button
          onClick={clear}
          className="btn-cancel"
          aria-label="close"
          style={{ padding: "4px 8px" }}
        >
          <X size={12} />
        </button>
      </div>

      <div className="betslip-nums">
        <div>
          <div className="text-label" style={{ marginBottom: 2 }}>Odds</div>
          <input
            type="number"
            step="0.01"
            min="1.01"
            value={entry.odds}
            onChange={(e) => update({ odds: Number(e.target.value) })}
          />
        </div>
        <div>
          <div className="text-label" style={{ marginBottom: 2 }}>Stake (coins)</div>
          <input
            type="number"
            step="1"
            min="1"
            value={entry.stake}
            onChange={(e) => update({ stake: Number(e.target.value) })}
          />
        </div>
      </div>

      <div className="betslip-quickstakes">
        {FAST_STAKES.map((s) => (
          <button key={s} onClick={() => update({ stake: s })}>
            {s}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, fontSize: "0.75rem" }}>
        <div>
          <div className="text-caption">
            {entry.side === "BACK" ? "Profit" : "Liability"}
          </div>
          <div className="font-mono-num" style={{ fontWeight: 700, color: "var(--success)" }}>
            {(entry.side === "BACK" ? potentialProfit : liability).toFixed(2)} 🪙
          </div>
        </div>
        <div>
          <div className="text-caption">
            {entry.side === "BACK" ? "Liability" : "Profit"}
          </div>
          <div className="font-mono-num" style={{ fontWeight: 700, color: "var(--danger)" }}>
            {(entry.side === "BACK" ? liability : potentialProfit).toFixed(2)} 🪙
          </div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 6 }}>
        <button className="btn-cancel" onClick={clear}>Cancel</button>
        <button className="btn-place" style={{ flex: 1 }} onClick={place} disabled={placing}>
          {placing ? "Placing…" : `Place Bet · ${entry.stake.toFixed(2)} coins`}
        </button>
      </div>
    </div>
  );
}
