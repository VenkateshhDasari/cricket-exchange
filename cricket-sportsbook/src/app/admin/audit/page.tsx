"use client";

import { useEffect, useState } from "react";

type Event = {
  id: number;
  actorType: string;
  actor: { email: string } | null;
  action: string;
  subjectType: string | null;
  subjectId: number | null;
  metadata: string;
  ip: string | null;
  createdAt: string;
};

export default function AuditLogPage() {
  const [events, setEvents] = useState<Event[]>([]);
  useEffect(() => {
    fetch("/api/admin/audit").then((r) => r.json()).then((d) => setEvents(d.events ?? []));
  }, []);

  return (
    <div>
      <h2 className="font-display text-3xl mb-4">Audit Log</h2>
      <p className="text-caption mb-3">
        Append-only. Production: mirror to S3 Object Lock (Compliance mode), 7-year retention, signed with KMS.
      </p>
      <div className="card overflow-hidden w-full">
        <div className="w-full overflow-x-auto">
          <table style={{ minWidth: "max-content", width: "100%" }}>
            <thead className="table-header sticky top-0 z-[1]">
              <tr>
                <th className="table-th whitespace-nowrap">When</th>
                <th className="table-th whitespace-nowrap">Actor</th>
                <th className="table-th whitespace-nowrap">Action</th>
                <th className="table-th whitespace-nowrap">Subject</th>
                <th className="table-th whitespace-nowrap">Metadata</th>
                <th className="table-th whitespace-nowrap">IP</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className="table-row">
                  <td className="table-td text-caption whitespace-nowrap">{new Date(e.createdAt).toLocaleString("en-GB")}</td>
                  <td className="table-td whitespace-nowrap">{e.actorType}{e.actor ? ` · ${e.actor.email}` : ""}</td>
                  <td className="table-td font-mono-num text-sm whitespace-nowrap">{e.action}</td>
                  <td className="table-td text-caption whitespace-nowrap">{e.subjectType ? `${e.subjectType}#${e.subjectId}` : ""}</td>
                  <td className="table-td text-caption" style={{ fontFamily: "monospace", fontSize: "0.75rem", maxWidth: 420, overflow: "hidden", textOverflow: "ellipsis" }}>{e.metadata}</td>
                  <td className="table-td text-caption">{e.ip ?? "—"}</td>
                </tr>
              ))}
              {events.length === 0 && (
                <tr><td className="table-td" colSpan={6} style={{ textAlign: "center", color: "var(--text-secondary)" }}>No events.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t" style={{ background: "var(--surface-low)", borderColor: "var(--border)" }}>
          <span className="text-sm" style={{ color: "var(--text-secondary)" }}>{events.length} events</span>
        </div>
      </div>
    </div>
  );
}
