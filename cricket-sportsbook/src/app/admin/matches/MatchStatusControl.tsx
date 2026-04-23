"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

export default function MatchStatusControl({ id, current }: { id: number; current: string }) {
  const router = useRouter();
  async function set(status: string) {
    const res = await fetch(`/api/admin/matches/${id}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
    if (res.ok) {
      toast.success(`Status → ${status}`);
      router.refresh();
    } else {
      toast.error("failed");
    }
  }
  return (
    <select
      className="input-field"
      style={{ padding: "0.3rem 0.5rem", fontSize: "0.8125rem", width: "auto" }}
      value={current}
      onChange={(e) => set(e.target.value)}
    >
      <option value="SCHEDULED">SCHEDULED</option>
      <option value="IN_PLAY">IN_PLAY</option>
      <option value="COMPLETED">COMPLETED</option>
      <option value="ABANDONED">ABANDONED</option>
      <option value="VOID">VOID</option>
    </select>
  );
}
