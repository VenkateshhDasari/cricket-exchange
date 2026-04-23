import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/auth";
import AdminNav from "./AdminNav";
import { Shield } from "lucide-react";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.role !== "ADMIN" && s.role !== "TRADER") redirect("/");
  return (
    <div style={{ background: "var(--bg)" }} className="min-h-screen">
      <div className="topbar">
        <div className="mx-auto max-w-[1400px] px-4 py-3 flex items-center gap-4">
          <Link href="/admin" className="flex items-center gap-2 font-display text-xl" style={{ color: "var(--ink)" }}>
            <Shield size={20} /> Admin
          </Link>
          <AdminNav />
          <div className="ml-auto flex items-center gap-2">
            <Link href="/" className="btn btn-sm btn-ghost">← Back to site</Link>
          </div>
        </div>
      </div>
      <main className="mx-auto max-w-[1400px] px-4 py-6">{children}</main>
    </div>
  );
}
