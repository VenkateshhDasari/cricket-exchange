import { db } from "./db";
import { executeTransfer, getHouseAccount, getUserAccount } from "./ledger";
import { checkEligibility } from "./auth";
import { audit } from "./audit";

export type PlaceBetInput = {
  userId: number;
  marketId: number;
  selectionId: number;
  side: "BACK" | "LAY";
  stakeMinor: bigint;
  oddsDecimal: number;
  idempotencyKey: string;
  clientIp?: string;
  deviceFingerprint?: string;
};

export type PlaceBetError =
  | { code: "INELIGIBLE"; message: string }
  | { code: "MARKET_CLOSED"; message: string }
  | { code: "SELECTION_SUSPENDED"; message: string }
  | { code: "ODDS_CHANGED"; message: string; currentOdds: number }
  | { code: "STAKE_BELOW_MIN"; message: string; min: number }
  | { code: "STAKE_ABOVE_LIMIT"; message: string; limit: number }
  | { code: "INSUFFICIENT_FUNDS"; message: string; balanceMinor: string }
  | { code: "INVALID"; message: string };

export type PlaceBetOk = {
  ok: true;
  betId: number;
  status: string;
  liabilityMinor: bigint;
  potentialReturnMinor: bigint;
};

const MIN_STAKE_MINOR = 100n; // £1.00

export async function placeBet(
  input: PlaceBetInput
): Promise<PlaceBetOk | { ok: false; error: PlaceBetError }> {
  // 0. Idempotency: if this user already has a bet with this key, return it.
  const dup = await db.bet.findFirst({
    where: { userId: input.userId, idempotencyKey: input.idempotencyKey }
  });
  if (dup) {
    return {
      ok: true,
      betId: dup.id,
      status: dup.status,
      liabilityMinor: dup.liabilityMinor,
      potentialReturnMinor: dup.potentialReturnMinor
    };
  }

  // 1. Eligibility (age, self-exclusion, frozen).
  const elig = await checkEligibility(input.userId);
  if (!elig.ok) {
    return { ok: false, error: { code: "INELIGIBLE", message: elig.reason } };
  }

  // 2. Stake floor and user-level per-bet cap.
  if (input.stakeMinor < MIN_STAKE_MINOR) {
    return {
      ok: false,
      error: { code: "STAKE_BELOW_MIN", message: "minimum £1.00", min: 1 }
    };
  }
  const user = await db.user.findUnique({ where: { id: input.userId } });
  if (!user) return { ok: false, error: { code: "INVALID", message: "user missing" } };
  if (input.stakeMinor > user.singleBetLimit) {
    return {
      ok: false,
      error: {
        code: "STAKE_ABOVE_LIMIT",
        message: "exceeds per-bet limit",
        limit: Number(user.singleBetLimit) / 100
      }
    };
  }

  // 3. Market + selection state + odds check.
  const selection = await db.selection.findUnique({
    where: { id: input.selectionId },
    include: { market: true }
  });
  if (!selection || selection.marketId !== input.marketId) {
    return { ok: false, error: { code: "INVALID", message: "selection not in market" } };
  }
  if (selection.market.status !== "OPEN") {
    return {
      ok: false,
      error: { code: "MARKET_CLOSED", message: `market is ${selection.market.status}` }
    };
  }
  if (selection.status !== "OPEN") {
    return { ok: false, error: { code: "SELECTION_SUSPENDED", message: "selection suspended" } };
  }

  const currentOdds =
    input.side === "BACK" ? selection.backOdds : selection.layOdds;
  if (currentOdds == null) {
    return { ok: false, error: { code: "SELECTION_SUSPENDED", message: "no price" } };
  }
  // Allow ≤1% tolerance (price jitter); reject if user's odds are worse than current.
  const ratio = input.oddsDecimal / currentOdds;
  if (ratio < 0.99 || ratio > 1.01) {
    return {
      ok: false,
      error: { code: "ODDS_CHANGED", message: "odds moved", currentOdds }
    };
  }

  // 4. Compute liability and return. BACK: liability=stake, return=stake*odds.
  //    LAY: liability=(odds-1)*stake, return=stake (you win the backer's stake).
  const odds = input.oddsDecimal;
  let liabilityMinor: bigint;
  let potentialReturnMinor: bigint;
  if (input.side === "BACK") {
    liabilityMinor = input.stakeMinor;
    potentialReturnMinor = BigInt(Math.round(Number(input.stakeMinor) * odds));
  } else {
    liabilityMinor = BigInt(Math.round(Number(input.stakeMinor) * (odds - 1)));
    potentialReturnMinor = input.stakeMinor;
  }

  // 5. Check available funds (main account covers liability).
  const mainAcct = await getUserAccount(input.userId, "user_main");
  const lockedAcct = await getUserAccount(input.userId, "user_locked");
  if (!mainAcct || !lockedAcct) {
    return { ok: false, error: { code: "INVALID", message: "wallet accounts missing" } };
  }
  if (mainAcct.balanceMinor < liabilityMinor) {
    return {
      ok: false,
      error: {
        code: "INSUFFICIENT_FUNDS",
        message: "insufficient balance",
        balanceMinor: mainAcct.balanceMinor.toString()
      }
    };
  }

  // 6. Place bet + move liability to locked ATOMICALLY in one $transaction.
  try {
    const { betId, txId } = await db.$transaction(async (tx) => {
      // Happy path inside a short critical section.
      // Inside the transaction, re-check idempotency (race window):
      const dupInside = await tx.bet.findFirst({
        where: { userId: input.userId, idempotencyKey: input.idempotencyKey }
      });
      if (dupInside) {
        return { betId: dupInside.id, txId: dupInside.placeTxId ?? 0 };
      }

      // Re-read current selection price inside tx to avoid stale-odds race
      const freshSel = await tx.selection.findUnique({
        where: { id: input.selectionId },
        include: { market: true }
      });
      if (!freshSel || freshSel.market.status !== "OPEN" || freshSel.status !== "OPEN") {
        throw new BetEngineAbort({
          code: "MARKET_CLOSED",
          message: `market is ${freshSel?.market.status ?? "missing"}`
        });
      }
      const freshOdds = input.side === "BACK" ? freshSel.backOdds : freshSel.layOdds;
      if (freshOdds == null) {
        throw new BetEngineAbort({ code: "SELECTION_SUSPENDED", message: "no price" });
      }
      const freshRatio = input.oddsDecimal / freshOdds;
      if (freshRatio < 0.99 || freshRatio > 1.01) {
        throw new BetEngineAbort({
          code: "ODDS_CHANGED",
          message: "odds moved",
          currentOdds: freshOdds
        });
      }

      // Re-read balance to prevent over-spend race
      const freshMain = await tx.account.findUnique({ where: { id: mainAcct.id } });
      if (!freshMain || freshMain.balanceMinor < liabilityMinor) {
        throw new BetEngineAbort({
          code: "INSUFFICIENT_FUNDS",
          message: "insufficient balance",
          balanceMinor: (freshMain?.balanceMinor ?? 0n).toString()
        });
      }

      const created = await tx.bet.create({
        data: {
          userId: input.userId,
          marketId: input.marketId,
          selectionId: input.selectionId,
          side: input.side,
          stakeMinor: input.stakeMinor,
          oddsDecimal: odds,
          potentialReturnMinor,
          liabilityMinor,
          status: "ACCEPTED",
          idempotencyKey: input.idempotencyKey,
          clientIp: input.clientIp,
          deviceFingerprint: input.deviceFingerprint
        }
      });

      const xfer = await executeTransfer(
        {
          txType: "bet_place",
          idempotencyKey: `bet_place:${created.id}`,
          referenceType: "bet",
          referenceId: created.id,
          createdBy: `user:${input.userId}`,
          legs: [
            { accountId: mainAcct.id, amountMinor: -liabilityMinor },
            { accountId: lockedAcct.id, amountMinor: liabilityMinor }
          ]
        },
        tx
      );

      await tx.bet.update({
        where: { id: created.id },
        data: { placeTxId: xfer.txId }
      });

      return { betId: created.id, txId: xfer.txId };
    }, { maxWait: 30_000, timeout: 20_000 });

    await audit({
      actorType: "USER",
      actorId: input.userId,
      action: "bet.placed",
      subjectType: "bet",
      subjectId: betId,
      metadata: {
        marketId: input.marketId,
        selectionId: input.selectionId,
        side: input.side,
        stake: input.stakeMinor.toString(),
        odds,
        liability: liabilityMinor.toString()
      },
      ip: input.clientIp
    });

    return {
      ok: true,
      betId,
      status: "ACCEPTED",
      liabilityMinor,
      potentialReturnMinor
    };
  } catch (err: any) {
    if (err instanceof BetEngineAbort) {
      return { ok: false, error: err.payload };
    }
    // Unique constraint collision on (userId, idempotencyKey) means we lost a
    // race with another request that completed first — return that bet.
    if (err?.code === "P2002") {
      const prior = await db.bet.findFirst({
        where: { userId: input.userId, idempotencyKey: input.idempotencyKey }
      });
      if (prior) {
        return {
          ok: true,
          betId: prior.id,
          status: prior.status,
          liabilityMinor: prior.liabilityMinor,
          potentialReturnMinor: prior.potentialReturnMinor
        };
      }
    }
    return { ok: false, error: { code: "INVALID", message: err?.message ?? "placement failed" } };
  }
}

class BetEngineAbort extends Error {
  constructor(public payload: PlaceBetError) {
    super(payload.message);
  }
}

// ──────────────────────────────── Settlement ───────────────────────────────

export async function settleMarket(marketId: number, winningSelectionId: number, adminId: number) {
  const market = await db.market.findUnique({
    where: { id: marketId },
    include: { bets: true, selections: true }
  });
  if (!market) throw new Error("market not found");
  if (market.status === "SETTLED") throw new Error("already settled");

  const winning = market.selections.find((s) => s.id === winningSelectionId);
  if (!winning) throw new Error("winning selection not in market");

  // Close market first.
  await db.market.update({
    where: { id: marketId },
    data: {
      status: "SETTLED",
      closedAt: new Date(),
      settledAt: new Date(),
      winningSelectionId: winningSelectionId
    }
  });

  const houseLiability = await getHouseAccount("house_liability");
  const houseRevenue = await getHouseAccount("house_revenue");
  if (!houseLiability || !houseRevenue) throw new Error("house accounts missing");

  for (const bet of market.bets) {
    if (bet.status !== "ACCEPTED" && bet.status !== "MATCHED") continue;

    const backWon = bet.side === "BACK" && bet.selectionId === winningSelectionId;
    const layWon = bet.side === "LAY" && bet.selectionId !== winningSelectionId;
    const userWon = backWon || layWon;

    const userMain = await getUserAccount(bet.userId, "user_main");
    const userLocked = await getUserAccount(bet.userId, "user_locked");
    if (!userMain || !userLocked) continue;

    if (userWon) {
      // Refund liability, credit winnings (= potentialReturn - stake for BACK; for LAY: stake - 0 = stake).
      // Simpler: winnings-above-stake = potentialReturn - liability (BACK) ; stake (LAY, since we risk odds-1 * stake to win stake).
      // Unified: creditToMain = (BACK) potentialReturn ; (LAY) liability + potentialReturn (= (odds-1)*stake + stake = odds*stake? no)
      // Correct model:
      //   BACK win: locked→main (refund stake), house_liability→main (profit = stake*(odds-1))
      //   LAY  win: locked→main (refund (odds-1)*stake), backer's stake moves to us but we track at market level.
      //             For a book (not exchange), LAY win simply: locked→main (refund liability), house_liability→main (win = stake).
      const profitMinor = backWon
        ? BigInt(Math.round(Number(bet.stakeMinor) * (bet.oddsDecimal - 1)))
        : bet.stakeMinor;

      await executeTransfer({
        txType: "bet_settle_win",
        idempotencyKey: `bet_settle:${bet.id}`,
        referenceType: "bet",
        referenceId: bet.id,
        createdBy: `admin:${adminId}`,
        legs: [
          // 1) refund liability
          { accountId: userLocked.id, amountMinor: -bet.liabilityMinor },
          { accountId: userMain.id, amountMinor: bet.liabilityMinor },
          // 2) pay winnings
          { accountId: houseLiability.id, amountMinor: -profitMinor },
          { accountId: userMain.id, amountMinor: profitMinor }
        ]
      });
      await db.bet.update({
        where: { id: bet.id },
        data: { status: "SETTLED_WON", settledAt: new Date() }
      });
    } else {
      // User lost. Liability → house_revenue.
      await executeTransfer({
        txType: "bet_settle_loss",
        idempotencyKey: `bet_settle:${bet.id}`,
        referenceType: "bet",
        referenceId: bet.id,
        createdBy: `admin:${adminId}`,
        legs: [
          { accountId: userLocked.id, amountMinor: -bet.liabilityMinor },
          { accountId: houseRevenue.id, amountMinor: bet.liabilityMinor }
        ]
      });
      await db.bet.update({
        where: { id: bet.id },
        data: { status: "SETTLED_LOST", settledAt: new Date() }
      });
    }
  }

  await audit({
    actorType: "ADMIN",
    actorId: adminId,
    action: "market.settled",
    subjectType: "market",
    subjectId: marketId,
    metadata: { winningSelectionId, betCount: market.bets.length }
  });
}

export async function voidMarket(marketId: number, adminId: number, reason: string) {
  const market = await db.market.findUnique({
    where: { id: marketId },
    include: { bets: true }
  });
  if (!market) throw new Error("market not found");

  await db.market.update({
    where: { id: marketId },
    data: { status: "VOIDED", closedAt: new Date() }
  });

  for (const bet of market.bets) {
    if (bet.status !== "ACCEPTED" && bet.status !== "MATCHED") continue;
    const userMain = await getUserAccount(bet.userId, "user_main");
    const userLocked = await getUserAccount(bet.userId, "user_locked");
    if (!userMain || !userLocked) continue;

    await executeTransfer({
      txType: "refund",
      idempotencyKey: `bet_void:${bet.id}`,
      referenceType: "bet",
      referenceId: bet.id,
      createdBy: `admin:${adminId}`,
      legs: [
        { accountId: userLocked.id, amountMinor: -bet.liabilityMinor },
        { accountId: userMain.id, amountMinor: bet.liabilityMinor }
      ]
    });
    await db.bet.update({
      where: { id: bet.id },
      data: { status: "VOIDED", settledAt: new Date() }
    });
  }

  await audit({
    actorType: "ADMIN",
    actorId: adminId,
    action: "market.voided",
    subjectType: "market",
    subjectId: marketId,
    metadata: { reason }
  });
}
