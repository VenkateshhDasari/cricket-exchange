"use client";

import { useBetSlip } from "@/store/betSlip";
import OddsCell from "./OddsCell";
import { projectPosition } from "@/lib/position";

type Selection = {
  id: number;
  name: string;
  backOdds: number | null;
  layOdds: number | null;
  backVolumeMinor: string | number | null;
  layVolumeMinor: string | number | null;
  status: string;
};

type Props = {
  marketId: number;
  marketTitle: string;
  matchLabel: string;
  selections: Selection[];
  suspended: boolean;
  /** Per-selection current P/L. marketId→selectionId→minor. */
  position?: Record<number, bigint>;
  /** style — 'full' (winner, 3+3 cells with depth) or 'book' (bookmaker, 1 back + 1 lay best only) */
  variant?: "full" | "book";
};

/**
 * Dense exchange market row. For "full" variant, we render the best price
 * plus two dim flankers on each side (the real exchange would show true depth
 * from the order book; we simulate depth by jittering ±1% around best).
 */
export default function MarketRow({
  marketId,
  marketTitle,
  matchLabel,
  selections,
  suspended,
  position,
  variant = "full"
}: Props) {
  const setEntry = useBetSlip((s) => s.set);
  const slipEntry = useBetSlip((s) => s.entry);

  // If the slip contains a bet on THIS market, project position to preview
  const previewPos = (() => {
    if (!slipEntry || slipEntry.marketId !== marketId) return undefined;
    return projectPosition(
      position,
      {
        selectionId: slipEntry.selectionId,
        side: slipEntry.side,
        stakeMinor: BigInt(Math.round(slipEntry.stake * 100)),
        oddsDecimal: slipEntry.odds
      },
      selections.map((s) => s.id)
    );
  })();

  return (
    <>
      {selections.map((sel) => {
        const back = sel.backOdds;
        const lay = sel.layOdds;
        const cellDisabled = suspended || sel.status !== "OPEN";

        const backLevels = spread(back, "back"); // [back3, back2, back1]
        const layLevels = spread(lay, "lay"); // [lay1, lay2, lay3]

        const onBack = (o: number | null) => () => {
          if (!o) return;
          setEntry({
            marketId,
            marketTitle,
            selectionId: sel.id,
            selectionName: sel.name,
            side: "BACK",
            odds: o,
            stake: 10,
            matchLabel
          });
        };
        const onLay = (o: number | null) => () => {
          if (!o) return;
          setEntry({
            marketId,
            marketTitle,
            selectionId: sel.id,
            selectionName: sel.name,
            side: "LAY",
            odds: o,
            stake: 10,
            matchLabel
          });
        };

        if (variant === "book") {
          return (
            <div key={sel.id} className="xrow">
              <div className="xrow-meta">
                <div className="xrow-title">{sel.name}</div>
                <div className="xrow-dash">-</div>
              </div>
              <div className="xrow-odds" style={{ gridTemplateColumns: "repeat(6, 1fr)" }}>
                <OddsCell kind="back" depth={3} odds={null} placeholder />
                <OddsCell kind="back" depth={2} odds={null} placeholder />
                <OddsCell
                  kind="back"
                  depth={1}
                  odds={back}
                  volume={sel.backVolumeMinor}
                  disabled={cellDisabled}
                  onClick={onBack(back)}
                />
                <OddsCell
                  kind="lay"
                  depth={1}
                  odds={lay}
                  volume={sel.layVolumeMinor}
                  disabled={cellDisabled}
                  onClick={onLay(lay)}
                />
                <OddsCell kind="lay" depth={2} odds={null} placeholder />
                <OddsCell kind="lay" depth={3} odds={null} placeholder />
                {suspended && <div className="xrow-suspended">Suspended</div>}
              </div>
            </div>
          );
        }

        return (
          <div key={sel.id} className="xrow">
            <div className="xrow-meta">
              <div className="xrow-title">{sel.name}</div>
              <PositionBadge current={position?.[sel.id]} preview={previewPos?.[sel.id]} />
            </div>
            <div className="xrow-odds">
              <OddsCell
                kind="back"
                depth={3}
                odds={backLevels[0]}
                volume={sel.backVolumeMinor ? Number(sel.backVolumeMinor) / 4 : null}
                disabled={cellDisabled}
                onClick={onBack(backLevels[0])}
              />
              <OddsCell
                kind="back"
                depth={2}
                odds={backLevels[1]}
                volume={sel.backVolumeMinor ? Number(sel.backVolumeMinor) / 2 : null}
                disabled={cellDisabled}
                onClick={onBack(backLevels[1])}
              />
              <OddsCell
                kind="back"
                depth={1}
                odds={backLevels[2]}
                volume={sel.backVolumeMinor}
                disabled={cellDisabled}
                onClick={onBack(backLevels[2])}
              />
              <OddsCell
                kind="lay"
                depth={1}
                odds={layLevels[0]}
                volume={sel.layVolumeMinor}
                disabled={cellDisabled}
                onClick={onLay(layLevels[0])}
              />
              <OddsCell
                kind="lay"
                depth={2}
                odds={layLevels[1]}
                volume={sel.layVolumeMinor ? Number(sel.layVolumeMinor) / 2 : null}
                disabled={cellDisabled}
                onClick={onLay(layLevels[1])}
              />
              <OddsCell
                kind="lay"
                depth={3}
                odds={layLevels[2]}
                volume={sel.layVolumeMinor ? Number(sel.layVolumeMinor) / 4 : null}
                disabled={cellDisabled}
                onClick={onLay(layLevels[2])}
              />
              {suspended && <div className="xrow-suspended">Suspended</div>}
            </div>
          </div>
        );
      })}
    </>
  );
}

function spread(best: number | null, side: "back" | "lay"): Array<number | null> {
  if (best == null) return [null, null, null];
  // back cells from worst->best (left to right), lay cells from best->worst
  const step = 0.01;
  if (side === "back") {
    return [round(best - 2 * step), round(best - step), round(best)];
  }
  return [round(best), round(best + step), round(best + 2 * step)];
}
function round(n: number) {
  return Math.max(1.01, Math.round(n * 100) / 100);
}

function PositionBadge({
  current,
  preview
}: {
  current?: bigint;
  preview?: bigint;
}) {
  const cur = current != null ? Number(current) / 100 : 0;
  const prev = preview != null ? Number(preview) / 100 : null;

  if (cur === 0 && prev == null) {
    return <div className="xrow-dash">-</div>;
  }

  const curColor = cur > 0 ? "var(--success)" : cur < 0 ? "var(--danger)" : "var(--text-muted)";
  const sign = (n: number) => (n > 0 ? "+" : "");

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.72rem", fontWeight: 700 }}>
      {cur !== 0 && (
        <span style={{ color: curColor }} className="font-mono-num">
          {sign(cur)}{cur.toFixed(2)}
        </span>
      )}
      {prev != null && prev !== cur && (
        <>
          <span style={{ color: "var(--text-muted)" }}>→</span>
          <span
            style={{
              color: prev > 0 ? "var(--success)" : prev < 0 ? "var(--danger)" : "var(--text-muted)",
              background: "var(--warning-soft)",
              padding: "1px 5px",
              borderRadius: 2
            }}
            className="font-mono-num"
          >
            {sign(prev)}{prev.toFixed(2)}
          </span>
        </>
      )}
    </div>
  );
}
