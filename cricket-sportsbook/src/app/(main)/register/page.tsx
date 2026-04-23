"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    email: "",
    password: "",
    firstName: "",
    lastName: "",
    dob: "",
    phone: "",
    postcode: ""
  });
  const [busy, setBusy] = useState(false);

  function upd(k: keyof typeof form, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "register failed");
      toast.success("Account created");
      router.push("/");
      router.refresh();
    } catch (e: any) {
      toast.error(e?.message ?? "register failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto mt-8">
      <h2 className="font-display text-3xl mb-2">Create account</h2>
      <p className="text-caption mb-4">
        UK residents 18+ only. By registering you agree to our T&amp;Cs and confirm you've read the
        responsible-gambling information.
      </p>
      <form onSubmit={submit} className="card p-6 grid grid-cols-2 gap-3">
        <label className="col-span-2 flex flex-col gap-1">
          <span className="text-label">Email</span>
          <input className="input-field" type="email" value={form.email} onChange={(e) => upd("email", e.target.value)} required />
        </label>
        <label className="col-span-2 flex flex-col gap-1">
          <span className="text-label">Password (min 8 chars)</span>
          <input className="input-field" type="password" minLength={8} value={form.password} onChange={(e) => upd("password", e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-label">First name</span>
          <input className="input-field" value={form.firstName} onChange={(e) => upd("firstName", e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-label">Last name</span>
          <input className="input-field" value={form.lastName} onChange={(e) => upd("lastName", e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-label">Date of birth</span>
          <input className="input-field" type="date" value={form.dob} onChange={(e) => upd("dob", e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-label">Postcode</span>
          <input className="input-field" value={form.postcode} onChange={(e) => upd("postcode", e.target.value)} />
        </label>
        <label className="col-span-2 flex flex-col gap-1">
          <span className="text-label">Phone (optional)</span>
          <input className="input-field" type="tel" value={form.phone} onChange={(e) => upd("phone", e.target.value)} />
        </label>
        <button type="submit" disabled={busy} className="btn btn-accent btn-lg col-span-2 mt-2">
          {busy ? "…" : "Create account"}
        </button>
        <div className="text-caption text-center col-span-2 mt-2">
          Already registered? <Link href="/login" className="underline">Log in</Link>
        </div>
      </form>
    </div>
  );
}
