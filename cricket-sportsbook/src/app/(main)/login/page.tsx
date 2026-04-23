"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("demo@local");
  const [password, setPassword] = useState("demo123");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "login failed");
      toast.success("Logged in");
      router.push(data.role === "ADMIN" || data.role === "TRADER" ? "/admin" : "/");
      router.refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "login failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-md mx-auto mt-10">
      <h2 className="font-display text-3xl mb-4">Log in</h2>
      <form onSubmit={submit} className="card p-6 flex flex-col gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-label">Email</span>
          <input className="input-field" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-label">Password</span>
          <input className="input-field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        <button type="submit" disabled={busy} className="btn btn-accent btn-lg mt-2">
          {busy ? "…" : "Log in"}
        </button>
        <div className="text-caption text-center mt-2">
          New here? <Link href="/register" className="underline">Create an account</Link>
        </div>
        <div className="text-caption text-center border-t pt-3 mt-2" style={{ borderColor: "var(--border)" }}>
          <strong>Demo:</strong> demo@local / demo123 (500 coins pre-granted)<br/>
          <strong>Admin:</strong> admin@local / admin123
        </div>
      </form>
    </div>
  );
}
