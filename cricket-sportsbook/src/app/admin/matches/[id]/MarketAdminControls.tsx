"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

type Selection = { id: number; name: string };

export default function MarketAdminControls({
  marketId,
  status,
  selections
}: {
  marketId: number;
  status: string;
  selections: Selection[];
}) {
  const router = useRouter();
  const [winner, setWinner] = useState<number | null>(selections[0]?.id ?? null);
  const [busy, setBusy] = useState(false);

  async function setStatus(s: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/markets/${marketId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: s })
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success(`Market ${s}`);
      router.refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "failed");
    } finally { setBusy(false); }
  }

  async function settle() {
    if (!winner) return;
    if (!confirm(`Settle market with winner = ${selections.find(x => x.id === winner)?.name}? Cannot be undone.`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/markets/${marketId}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "settle", winningSelectionId: winner })
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Settled");
      router.refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "failed");
    } finally { setBusy(false); }
  }

  async function voidIt() {
    const reason = prompt("Void reason?");
    if (reason == null) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/markets/${marketId}/settle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "void", reason })
      });
      if (!res.ok) throw new Error((await res.json()).error);
      toast.success("Voided");
      router.refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "failed");
    } finally { setBusy(false); }
  }

  const canSettle = status === "OPEN" || status === "SUSPENDED" || status === "CLOSED";

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {status === "OPEN" && (
        <button className="btn btn-sm btn-secondary" onClick={() => setStatus("SUSPENDED")} disabled={busy}>Suspend</button>
      )}
      {status === "SUSPENDED" && (
        <button className="btn btn-sm btn-secondary" onClick={() => setStatus("OPEN")} disabled={busy}>Resume</button>
      )}
      {canSettle && (
        <>
          <select
            className="input-field"
            style={{ padding: "0.3rem 0.5rem", fontSize: "0.8125rem", width: "auto" }}
            value={winner ?? ""}
            onChange={(e) => setWinner(Number(e.target.value))}
            disabled={busy}
          >
            {selections.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <button className="btn btn-sm btn-success" onClick={settle} disabled={busy}>Settle</button>
          <button className="btn btn-sm btn-danger" onClick={voidIt} disabled={busy}>Void</button>
        </>
      )}
      {status === "SETTLED" && <span className="badge badge-success">Settled</span>}
      {status === "VOIDED" && <span className="badge badge-warning">Voided</span>}
    </div>
  );
}
