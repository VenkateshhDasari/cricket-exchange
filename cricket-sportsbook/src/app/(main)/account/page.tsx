"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

type Me = {
  user: {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    kycStatus: string;
    kycTier: number;
  } | null;
};

export default function AccountPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [limits, setLimits] = useState({ daily: 500, weekly: 2000, monthly: 5000, singleBet: 1000 });
  const [selfExcludeDays, setSelfExcludeDays] = useState<number>(180);

  useEffect(() => {
    fetch("/api/me").then((r) => r.json()).then(setMe);
  }, []);

  async function saveLimits() {
    const res = await fetch("/api/account/limits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(limits)
    });
    if (res.ok) toast.success("Limits saved");
    else toast.error("Failed");
  }

  async function selfExclude() {
    if (!confirm(`Self-exclude for ${selfExcludeDays} days? You will be logged out and cannot log in until the period ends.`)) return;
    const res = await fetch("/api/account/self-exclude", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ durationDays: selfExcludeDays })
    });
    if (res.ok) {
      toast.success("Self-exclusion applied");
      setTimeout(() => (window.location.href = "/login"), 1000);
    } else toast.error("Failed");
  }

  if (!me?.user) {
    return <div>Please <a href="/login" className="underline">log in</a>.</div>;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl">
      <h2 className="font-display text-3xl col-span-full">Account</h2>

      <div className="card p-4 flex flex-col gap-2">
        <div className="text-heading">Profile</div>
        <Row label="Name">{me.user.firstName} {me.user.lastName}</Row>
        <Row label="Email">{me.user.email}</Row>
        <Row label="KYC">
          {me.user.kycStatus === "VERIFIED"
            ? <span className="badge badge-success">Verified (Tier {me.user.kycTier})</span>
            : <span className="badge badge-warning">{me.user.kycStatus}</span>}
        </Row>
      </div>

      <div className="card p-4 flex flex-col gap-3">
        <div className="text-heading">Deposit & stake limits</div>
        <p className="text-caption">UKGC RG 3.4: lower limits apply immediately. Raises apply after 24h in production. Here they apply immediately.</p>
        <LimitInput label="Daily deposit (coins)" v={limits.daily} on={(v) => setLimits({ ...limits, daily: v })} />
        <LimitInput label="Weekly deposit (coins)" v={limits.weekly} on={(v) => setLimits({ ...limits, weekly: v })} />
        <LimitInput label="Monthly deposit (coins)" v={limits.monthly} on={(v) => setLimits({ ...limits, monthly: v })} />
        <LimitInput label="Single-bet max (coins)" v={limits.singleBet} on={(v) => setLimits({ ...limits, singleBet: v })} />
        <button onClick={saveLimits} className="btn btn-accent">Save limits</button>
      </div>

      <div className="card p-4 flex flex-col gap-3 col-span-full" style={{ borderColor: "var(--danger-soft)" }}>
        <div className="text-heading" style={{ color: "var(--danger)" }}>Self-exclusion</div>
        <p className="text-caption">Blocks your account from all activity for the chosen period. Your identity is added to our exclusion register; in production this mirrors to GAMSTOP.</p>
        <div className="flex gap-2 items-end">
          <div style={{ maxWidth: 200 }}>
            <label className="text-label block mb-1">Duration (days)</label>
            <select
              className="input-field"
              value={selfExcludeDays}
              onChange={(e) => setSelfExcludeDays(Number(e.target.value))}
            >
              <option value={1}>24 hours (cool-off)</option>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={180}>6 months</option>
              <option value={365}>1 year</option>
              <option value={365 * 5}>5 years</option>
            </select>
          </div>
          <button onClick={selfExclude} className="btn btn-danger">Self-exclude</button>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-1 border-b last:border-b-0" style={{ borderColor: "var(--border)" }}>
      <div className="text-caption">{label}</div>
      <div className="text-body">{children}</div>
    </div>
  );
}

function LimitInput({ label, v, on }: { label: string; v: number; on: (v: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="text-caption">{label}</span>
      <input
        type="number"
        className="input-field font-mono-num"
        style={{ maxWidth: 160 }}
        value={v}
        onChange={(e) => on(Number(e.target.value))}
      />
    </label>
  );
}
