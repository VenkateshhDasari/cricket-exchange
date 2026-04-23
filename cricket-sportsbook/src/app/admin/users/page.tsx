"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { clsx } from "clsx";
import { Coins, Eye, Snowflake, CheckCircle2 } from "lucide-react";

type AdminUser = {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  kycStatus: string;
  status: string;
  createdAt: string;
  accounts: Array<{ balanceMinor: string; accountType: string }>;
  _count: { bets: number };
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [grantUser, setGrantUser] = useState<AdminUser | null>(null);

  const load = () => fetch("/api/admin/users").then((r) => r.json()).then((d) => setUsers(d.users ?? []));
  useEffect(() => { load(); }, []);

  async function act(userId: number, action: string, payload: Record<string, any>) {
    const res = await fetch(`/api/admin/users/${userId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload })
    });
    if (res.ok) { toast.success("Updated"); load(); }
    else toast.error((await res.json()).error ?? "failed");
  }

  return (
    <div>
      <h2 className="font-display text-3xl mb-4">Users</h2>
      <div className="card overflow-hidden w-full">
        <div className="w-full overflow-x-auto">
          <table style={{ minWidth: "max-content", width: "100%" }}>
            <thead className="table-header sticky top-0 z-[1]">
              <tr>
                <th className="table-th whitespace-nowrap">#</th>
                <th className="table-th whitespace-nowrap">User</th>
                <th className="table-th whitespace-nowrap">Email</th>
                <th className="table-th whitespace-nowrap">Role</th>
                <th className="table-th whitespace-nowrap">KYC</th>
                <th className="table-th whitespace-nowrap">Status</th>
                <th className="table-th whitespace-nowrap">Balance</th>
                <th className="table-th whitespace-nowrap">Bets</th>
                <th className="table-th whitespace-nowrap">Joined</th>
                <th className="table-th whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const bal = Number(u.accounts[0]?.balanceMinor ?? "0") / 100;
                return (
                  <tr key={u.id} className="table-row">
                    <td className="table-td font-mono-num">{u.id}</td>
                    <td className="table-td whitespace-nowrap">
                      <Link href={`/admin/users/${u.id}`} style={{ color: "var(--accent)", fontWeight: 600 }}>
                        {u.firstName} {u.lastName}
                      </Link>
                    </td>
                    <td className="table-td">{u.email}</td>
                    <td className="table-td">{u.role}</td>
                    <td className="table-td"><KycPill s={u.kycStatus} /></td>
                    <td className="table-td">{u.status}</td>
                    <td className="table-td font-mono-num">{bal.toFixed(2)} 🪙</td>
                    <td className="table-td font-mono-num">{u._count.bets}</td>
                    <td className="table-td text-caption whitespace-nowrap">{new Date(u.createdAt).toLocaleDateString("en-GB")}</td>
                    <td className="table-td whitespace-nowrap">
                      <div className="flex gap-1 flex-wrap">
                        <button className="btn btn-sm btn-accent" onClick={() => setGrantUser(u)}>
                          <Coins size={13} /> Grant
                        </button>
                        <Link href={`/admin/users/${u.id}`} className="btn btn-sm btn-secondary">
                          <Eye size={13} /> View
                        </Link>
                        {u.kycStatus !== "VERIFIED" && (
                          <button className="btn btn-sm btn-success" onClick={() => act(u.id, "set_kyc", { kycStatus: "VERIFIED" })}>
                            <CheckCircle2 size={13} /> Verify
                          </button>
                        )}
                        {u.status === "ACTIVE" ? (
                          <button className="btn btn-sm btn-danger" onClick={() => act(u.id, "set_status", { status: "FROZEN" })}>
                            <Snowflake size={13} /> Freeze
                          </button>
                        ) : u.status === "FROZEN" ? (
                          <button className="btn btn-sm btn-secondary" onClick={() => act(u.id, "set_status", { status: "ACTIVE" })}>
                            Unfreeze
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr><td className="table-td" colSpan={10} style={{ textAlign: "center", color: "var(--text-secondary)" }}>No users.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t" style={{ background: "var(--surface-low)", borderColor: "var(--border)" }}>
          <span className="text-sm" style={{ color: "var(--text-secondary)" }}>{users.length} users</span>
        </div>
      </div>

      {grantUser && (
        <GrantModal
          user={grantUser}
          onClose={() => setGrantUser(null)}
          onDone={() => { setGrantUser(null); load(); }}
        />
      )}
    </div>
  );
}

function GrantModal({ user, onClose, onDone }: { user: AdminUser; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(100);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(sign: 1 | -1) {
    if (!amount || amount <= 0) return toast.error("Enter an amount");
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/grant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: sign * amount, reason })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "failed");
      toast.success(sign > 0 ? `+${amount} coins granted to ${user.firstName}` : `-${amount} coins debited from ${user.firstName}`);
      onDone();
    } catch (e: any) {
      toast.error(e?.message ?? "failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(28,20,16,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 100
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="card"
        style={{ width: 420, padding: "1.2rem", background: "var(--surface)", display: "flex", flexDirection: "column", gap: "0.75rem" }}
      >
        <div style={{ fontFamily: "Instrument Serif, serif", fontSize: "1.4rem" }}>
          Credit / debit coins
        </div>
        <div className="text-caption">
          {user.firstName} {user.lastName} · {user.email}<br/>
          Current balance: {(Number(user.accounts[0]?.balanceMinor ?? "0") / 100).toFixed(2)} 🪙
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label className="text-label">Amount (coins)</label>
          <input
            type="number"
            min="0"
            step="1"
            className="input-field font-mono-num"
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value))}
            autoFocus
          />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <label className="text-label">Reason (optional)</label>
          <input
            type="text"
            className="input-field"
            placeholder="e.g. starter bonus, support compensation"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="text-caption" style={{ padding: "0.5rem 0.75rem", background: "var(--warning-soft)", borderRadius: 4 }}>
          This creates a ledger entry tagged <code>admin_grant</code> and appears in the user&#39;s transaction history.
        </div>

        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
          <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-danger" onClick={() => submit(-1)} disabled={busy}>Debit</button>
          <button className="btn btn-accent" onClick={() => submit(1)} disabled={busy}>
            {busy ? "…" : `Credit +${amount} 🪙`}
          </button>
        </div>
      </div>
    </div>
  );
}

function KycPill({ s }: { s: string }) {
  const map: Record<string, string> = {
    VERIFIED: "badge-success",
    PENDING: "badge-warning",
    REJECTED: "badge-danger",
    UNVERIFIED: "badge-info"
  };
  return <span className={clsx("badge", map[s] ?? "badge-info")}>{s}</span>;
}
