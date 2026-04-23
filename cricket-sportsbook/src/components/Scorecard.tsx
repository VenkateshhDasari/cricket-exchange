"use client";

import { clsx } from "clsx";

export function Scorecard({
  homeTeam,
  awayTeam,
  scoreHome,
  scoreAway,
  ballsThisOver,
  status,
  competition,
  format
}: {
  homeTeam: string;
  awayTeam: string;
  scoreHome?: string | null;
  scoreAway?: string | null;
  ballsThisOver?: string | null;
  status: string;
  competition?: string;
  format?: string;
}) {
  const balls = (ballsThisOver ?? "").split(",").filter(Boolean);
  return (
    <div className="card p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        {status === "IN_PLAY" && (
          <span className="badge badge-danger"><span className="live-dot"></span>LIVE</span>
        )}
        {status === "SCHEDULED" && <span className="badge badge-info">Upcoming</span>}
        {status === "COMPLETED" && <span className="badge badge-success">Completed</span>}
        {competition && <span className="text-caption">{competition}</span>}
        {format && <span className="text-caption">· {format}</span>}
      </div>
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="font-display text-2xl">{homeTeam}</div>
          <div className="font-mono-num text-body" style={{ color: "var(--text-secondary)" }}>
            {scoreHome ?? "—"}
          </div>
        </div>
        <div className="text-label" style={{ opacity: 0.5 }}>vs</div>
        <div className="flex items-center gap-3">
          <div className="font-mono-num text-body" style={{ color: "var(--text-secondary)" }}>
            {scoreAway ?? "—"}
          </div>
          <div className="font-display text-2xl">{awayTeam}</div>
        </div>
      </div>
      {status === "IN_PLAY" && balls.length > 0 && (
        <div className="flex items-center gap-2">
          <div className="text-label">This over</div>
          <div className="flex gap-1.5">
            {balls.map((b, i) => {
              const key =
                b === "0" || b === "." ? "dot"
                : ["1", "2", "4", "6", "W"].includes(b) ? b
                : "0";
              return (
                <span key={i} className={clsx("ball-pill", `ball-${key}`)}>{b}</span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
