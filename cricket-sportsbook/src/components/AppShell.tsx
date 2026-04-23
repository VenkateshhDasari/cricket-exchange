"use client";

import { useEffect, useState } from "react";
import Sidebar from "@/components/Sidebar";
import TopStrip from "@/components/TopStrip";

type MeResponse = {
  user: { id: number; email: string; firstName: string; role: string } | null;
  balanceMinor: string;
};

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<MeResponse | null>(null);

  useEffect(() => {
    fetch("/api/me").then((r) => r.json()).then(setMe).catch(() => setMe({ user: null, balanceMinor: "0" }));
  }, []);

  return (
    <div className="app-shell">
      <Sidebar me={{ user: me?.user ?? null }} />
      <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <TopStrip />
        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
