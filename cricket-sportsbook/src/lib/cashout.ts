import { db } from "./db";
import { executeTransfer, getHouseAccount, getUserAccount } from "./ledger";
import { audit } from "./audit";

/**
 * Cashout logic.
 *
 * A user who placed a BACK on selection S at odds Oorig for stake K can
 * "cash out" before settlement by effectively taking the OPPOSITE side of
 * the same position at the CURRENT market odds Onow:
 *
 *   Original BACK @ Oorig profit if win = K * (Oorig - 1), loss if lose = K
 *   Hedging  LAY  @ Onow  means if S wins we lose Kh * (Onow - 1), else win Kh
 *
 * We choose Kh so the P/L is identical on both outcomes (i.e. "locked in"):
 *   K * (Oorig - 1) - Kh * (Onow - 1) == -K + Kh
 *   Solving:  Kh = K * Oorig / Onow
 *
 * Locked-in profit = K * (Oorig - Onow) / Onow
 * (positive if Onow < Oorig, i.e. the market moved in our favour since placement)
 *
 * Applied as a ledger transfer:
 *   - Refund liability (stake) from user_locked → user_main
 *   - Move (-lockedProfit) between user_main and house_liability
 *     (negative lockedProfit = user is taking a loss to close early)
 *
 * We tag the bet CASHED_OUT and set cashoutValueMinor for audit.
 *
 * LAY cashout mirrors the above — the hedge is a BACK at current odds.
 */

export type CashoutOffer = {
  betId: number;
  cashoutValueMinor: bigint;   // what the user receives back into user_main
  lockedProfitMinor: bigint;   // can be negative
  currentBackOdds: number | null;
  currentLayOdds: number | null;
};

export async function computeOffer(betId: number, userId: number): Promise<CashoutOffer | { error: string }> {
  const bet = await db.bet.findUnique({
    where: { id: betId },
    include: { selection: true }
  });
  if (!bet) return { error: "bet not found" };
  if (bet.userId !== userId) return { error: "not your bet" };
  if (!["ACCEPTED", "MATCHED"].includes(bet.status)) {
    return { error: `bet status ${bet.status} is not cashout-eligible` };
  }

  const sel = bet.selection;
  // To close a BACK we take the best LAY at the current market price.
  // To close a LAY  we take the best BACK.
  const currentOdds =
    bet.side === "BACK" ? sel.layOdds : sel.backOdds;
  if (currentOdds == null) {
    return { error: "no price available to cash out" };
  }

  const K = bet.stakeMinor;
  const Oorig = bet.oddsDecimal;
  const Onow = currentOdds;

  // lockedProfit (for BACK) = K * (Oorig - Onow) / Onow
  //  (positive when Onow < Oorig)
  // lockedProfit (for LAY)  = K * (Onow - Oorig) / Onow
  //  (positive when Onow > Oorig — market moved against the laid selection)
  const sign = bet.side === "BACK" ? 1 : -1;
  const lockedProfit = Math.round((Number(K) * sign * (Oorig - Onow)) / Onow);
  const lockedProfitMinor = BigInt(lockedProfit);

  // Cashout value returned to user_main = stake refund + locked profit/loss
  const cashoutValueMinor = bet.liabilityMinor + lockedProfitMinor;

  return {
    betId: bet.id,
    cashoutValueMinor,
    lockedProfitMinor,
    currentBackOdds: sel.backOdds,
    currentLayOdds: sel.layOdds
  };
}

export async function acceptCashout(betId: number, userId: number): Promise<{ ok: true; cashoutValueMinor: string } | { ok: false; error: string }> {
  // Re-compute offer inside a transaction so price doesn't move under us.
  const result = await db.$transaction(async (tx) => {
    const bet = await tx.bet.findUnique({
      where: { id: betId },
      include: { selection: true, market: true }
    });
    if (!bet) return { ok: false as const, error: "bet not found" };
    if (bet.userId !== userId) return { ok: false as const, error: "not your bet" };
    if (!["ACCEPTED", "MATCHED"].includes(bet.status)) {
      return { ok: false as const, error: `bet status ${bet.status} not eligible` };
    }
    if (bet.market.status !== "OPEN") {
      return { ok: false as const, error: "market not open" };
    }

    const currentOdds = bet.side === "BACK" ? bet.selection.layOdds : bet.selection.backOdds;
    if (currentOdds == null) return { ok: false as const, error: "no price" };

    const K = Number(bet.stakeMinor);
    const Oorig = bet.oddsDecimal;
    const Onow = currentOdds;
    const sign = bet.side === "BACK" ? 1 : -1;
    const lockedProfit = Math.round((K * sign * (Oorig - Onow)) / Onow);
    const lockedProfitMinor = BigInt(lockedProfit);
    const cashoutValueMinor = bet.liabilityMinor + lockedProfitMinor;

    const userMain = await getUserAccount(bet.userId, "user_main");
    const userLocked = await getUserAccount(bet.userId, "user_locked");
    const houseLiability = await getHouseAccount("house_liability");
    const houseRevenue = await getHouseAccount("house_revenue");
    if (!userMain || !userLocked || !houseLiability || !houseRevenue) {
      return { ok: false as const, error: "accounts missing" };
    }

    // Refund locked liability, then apply locked profit/loss.
    // Legs:
    //   1. user_locked  -= liabilityMinor
    //   2. user_main    += liabilityMinor
    //   3. if lockedProfit > 0:  house_liability -= lockedProfit;  user_main += lockedProfit
    //      if lockedProfit < 0:  user_main       -= |lp|;          house_revenue += |lp|
    const legs: Array<{ accountId: number; amountMinor: bigint }> = [
      { accountId: userLocked.id, amountMinor: -bet.liabilityMinor },
      { accountId: userMain.id, amountMinor: bet.liabilityMinor }
    ];
    if (lockedProfitMinor > 0n) {
      legs.push({ accountId: houseLiability.id, amountMinor: -lockedProfitMinor });
      legs.push({ accountId: userMain.id, amountMinor: lockedProfitMinor });
    } else if (lockedProfitMinor < 0n) {
      const absLoss = -lockedProfitMinor;
      legs.push({ accountId: userMain.id, amountMinor: -absLoss });
      legs.push({ accountId: houseRevenue.id, amountMinor: absLoss });
    }

    const xfer = await executeTransfer(
      {
        txType: "bet_cashout",
        idempotencyKey: `bet_cashout:${bet.id}`,
        referenceType: "bet",
        referenceId: bet.id,
        createdBy: `user:${userId}`,
        legs
      },
      tx
    );

    await tx.bet.update({
      where: { id: bet.id },
      data: {
        status: "CASHED_OUT",
        settledAt: new Date(),
        cashoutValueMinor,
        settleTxId: xfer.txId
      }
    });

    return {
      ok: true as const,
      cashoutValueMinor: cashoutValueMinor.toString(),
      auditMeta: {
        betId: bet.id,
        oddsOrig: Oorig,
        oddsNow: Onow,
        stake: bet.stakeMinor.toString(),
        lockedProfit: lockedProfitMinor.toString(),
        cashoutValue: cashoutValueMinor.toString()
      }
    };
  }, { maxWait: 30_000, timeout: 20_000 });

  // Audit outside the transaction — uses the top-level client; must not
  // deadlock against our own write lock.
  if (result.ok) {
    await audit({
      actorType: "USER",
      actorId: userId,
      action: "bet.cashout",
      subjectType: "bet",
      subjectId: result.auditMeta.betId,
      metadata: result.auditMeta
    });
  }
  return result;
}
