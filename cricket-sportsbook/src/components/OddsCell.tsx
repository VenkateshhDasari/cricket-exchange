"use client";

import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";

type Depth = 1 | 2 | 3; // 1 = best, 3 = worst/dimmest

export default function OddsCell({
  kind,
  depth,
  odds,
  volume,
  disabled,
  placeholder,
  onClick
}: {
  kind: "back" | "lay";
  depth: Depth;
  odds: number | null;
  volume?: number | string | null;
  disabled?: boolean;
  placeholder?: boolean;
  onClick?: () => void;
}) {
  const prev = useRef<number | null>(null);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    if (odds == null) return;
    if (prev.current != null && prev.current !== odds) {
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 340);
      return () => clearTimeout(t);
    }
    prev.current = odds;
  }, [odds]);

  if (placeholder || odds == null) {
    return (
      <div className="ocell placeholder">
        <span className="ocell-value">-</span>
        <span className="ocell-depth">-</span>
      </div>
    );
  }

  const cls = `ocell ${kind}-${depth}`;
  const vol = formatVol(volume);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={clsx(cls, flash && "flash")}
    >
      <span className="ocell-value">{odds.toFixed(2)}</span>
      <span className="ocell-depth">{vol}</span>
    </button>
  );
}

function formatVol(v: number | string | null | undefined): string {
  if (v == null || v === "") return "-";
  const n = typeof v === "string" ? Number(v) / 100 : v / 100;
  if (!Number.isFinite(n) || n <= 0) return "-";
  if (n >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return Math.round(n).toString();
}
