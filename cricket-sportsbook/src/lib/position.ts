import { db } from "./db";

/**
 * Compute a user's position on every market of a match.
 *
 * Returns a shape like:
 *   { [marketId]: { [selectionId]: netProfitMinor } }
 *
 * "If this selection wins" P/L contribution per bet:
 *   BACK on S  →  S wins: +stake*(odds-1)       else: -stake
 *   LAY  on S  →  S wins: -stake*(odds-1)       else: +stake
 *
 * Summed across all open + settled bets on that market.
 */

export type Position = Record<number, Record<number, bigint>>;

export async function computeMatchPosition(userId: number, matchId: number): Promise<Position> {
  const bets = await db.bet.findMany({
    where: {
      userId,
      market: { matchId },
      status: { in: ["ACCEPTED", "MATCHED", "SETTLED_WON", "SETTLED_LOST"] }
    },
    select: {
      id: true,
      marketId: true,
      selectionId: true,
      side: true,
      stakeMinor: true,
      oddsDecimal: true,
      liabilityMinor: true,
      status: true
    }
  });

  if (bets.length === 0) return {};

  // Collect unique market IDs + per-market selections
  const marketIds = Array.from(new Set(bets.map((b) => b.marketId)));
  const selections = await db.selection.findMany({
    where: { marketId: { in: marketIds } },
    select: { id: true, marketId: true }
  });

  const selsByMarket = new Map<number, number[]>();
  for (const s of selections) {
    const arr = selsByMarket.get(s.marketId) ?? [];
    arr.push(s.id);
    selsByMarket.set(s.marketId, arr);
  }

  const result: Position = {};
  for (const marketId of marketIds) {
    const selIds = selsByMarket.get(marketId) ?? [];
    const perSel: Record<number, bigint> = Object.fromEntries(selIds.map((id) => [id, 0n]));

    for (const bet of bets.filter((b) => b.marketId === marketId)) {
      const stake = bet.stakeMinor;
      const profitIfWon = BigInt(Math.round(Number(stake) * (bet.oddsDecimal - 1)));

      if (bet.side === "BACK") {
        for (const sid of selIds) {
          perSel[sid] += sid === bet.selectionId ? profitIfWon : -stake;
        }
      } else {
        // LAY: if the laid selection wins, we lose liability; if any other wins, we win stake
        for (const sid of selIds) {
          perSel[sid] += sid === bet.selectionId ? -profitIfWon : stake;
        }
      }
    }
    result[marketId] = perSel;
  }
  return result;
}

/**
 * Project position assuming ONE additional hypothetical bet.
 * Used for hover previews in the UI.
 */
export function projectPosition(
  current: Record<number, bigint> | undefined,
  hypothetical: {
    selectionId: number;
    side: "BACK" | "LAY";
    stakeMinor: bigint;
    oddsDecimal: number;
  },
  marketSelIds: number[]
): Record<number, bigint> {
  const base: Record<number, bigint> = Object.fromEntries(
    marketSelIds.map((id) => [id, current?.[id] ?? 0n])
  );
  const stake = hypothetical.stakeMinor;
  const profitIfWon = BigInt(Math.round(Number(stake) * (hypothetical.oddsDecimal - 1)));

  for (const sid of marketSelIds) {
    if (hypothetical.side === "BACK") {
      base[sid] += sid === hypothetical.selectionId ? profitIfWon : -stake;
    } else {
      base[sid] += sid === hypothetical.selectionId ? -profitIfWon : stake;
    }
  }
  return base;
}
