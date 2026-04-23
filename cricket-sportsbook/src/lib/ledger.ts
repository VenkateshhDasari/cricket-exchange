import { db } from "./db";
import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Double-entry ledger. Every money movement is two entries summing to zero.
 * Idempotent by idempotencyKey — safe to retry.
 *
 * Caller provides legs: [{accountId, amount}] where amount is SIGNED (debit = negative).
 * SUM(legs.amount) MUST be 0 per currency, or the transfer is rejected.
 *
 * NOTE: for dev (SQLite) we enforce the sum-to-zero invariant in code.
 * For production (Postgres) add a deferrable constraint trigger — see ARCHITECTURE.md §3.1.
 */

export type Leg = {
  accountId: number;
  amountMinor: bigint;
  currency?: string;
};

export type TransferInput = {
  txType: string;
  idempotencyKey: string;
  referenceType?: string;
  referenceId?: number;
  createdBy?: string;
  legs: Leg[];
};

export type TransferResult = {
  txId: number;
  alreadyApplied: boolean;
};

// Transaction client type — either the normal client or an active $transaction.
type TxClient = PrismaClient | Prisma.TransactionClient;

/**
 * Applies the transfer using the given client. If a $transaction client is
 * passed, the caller is responsible for commit/rollback. If the default client
 * is passed, this function opens its own $transaction.
 */
export async function executeTransfer(
  input: TransferInput,
  client?: TxClient
): Promise<TransferResult> {
  // Group by currency, assert each group sums to zero BEFORE touching DB.
  const byCcy = new Map<string, bigint>();
  for (const leg of input.legs) {
    const c = leg.currency ?? "GBP";
    byCcy.set(c, (byCcy.get(c) ?? 0n) + leg.amountMinor);
  }
  for (const [c, sum] of byCcy) {
    if (sum !== 0n) {
      throw new LedgerError(`imbalanced legs for currency ${c}: ${sum}`);
    }
  }

  const run = async (tx: TxClient) => {
    // Idempotency check — if a tx with this key exists, return it.
    const existing = await tx.ledgerTransaction.findUnique({
      where: { idempotencyKey: input.idempotencyKey }
    });
    if (existing) return { txId: existing.id, alreadyApplied: true };

    const ledgerTx = await tx.ledgerTransaction.create({
      data: {
        txType: input.txType,
        idempotencyKey: input.idempotencyKey,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        createdBy: input.createdBy ?? "system"
      }
    });

    for (const leg of input.legs) {
      await tx.ledgerEntry.create({
        data: {
          txId: ledgerTx.id,
          accountId: leg.accountId,
          amountMinor: leg.amountMinor,
          currency: leg.currency ?? "GBP"
        }
      });
      await tx.account.update({
        where: { id: leg.accountId },
        data: { balanceMinor: { increment: leg.amountMinor } }
      });
    }

    // Post-write sanity: no account may go negative unless allowed.
    for (const leg of input.legs) {
      const acc = await tx.account.findUnique({ where: { id: leg.accountId } });
      if (!acc) throw new LedgerError(`missing account ${leg.accountId}`);
      if (acc.balanceMinor < 0n && !ALLOWED_NEGATIVE.has(acc.accountType)) {
        throw new LedgerError(
          `negative balance on ${acc.accountType} acct ${acc.id} — refusing`
        );
      }
    }

    return { txId: ledgerTx.id, alreadyApplied: false };
  };

  if (client) return run(client);
  return db.$transaction((tx) => run(tx), { maxWait: 30_000, timeout: 20_000 });
}

const ALLOWED_NEGATIVE = new Set(["house_liability", "duty_payable"]);

export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
  }
}

// ──────────────────────────────── Helpers ────────────────────────────────

export async function ensureUserAccounts(userId: number, currency = "GBP") {
  const types = ["user_main", "user_bonus", "user_locked"];
  for (const t of types) {
    await db.account.upsert({
      where: {
        userId_accountType_currency: {
          userId,
          accountType: t,
          currency
        }
      },
      update: {},
      create: { userId, accountType: t, currency }
    });
  }
}

export async function ensureHouseAccounts(currency = "GBP") {
  const types = [
    "house_liability",
    "house_revenue",
    "pg_suspense",
    "promo_pool",
    "duty_payable"
  ];
  for (const t of types) {
    // Prisma can't use a compound unique-index `where` when one of the
    // components is null, so find-then-create manually.
    const existing = await db.account.findFirst({
      where: { userId: null, accountType: t, currency }
    });
    if (!existing) {
      await db.account.create({ data: { userId: null, accountType: t, currency } });
    }
  }
}

export async function getUserAccount(userId: number, accountType: string, currency = "GBP") {
  return db.account.findUnique({
    where: {
      userId_accountType_currency: { userId, accountType, currency }
    }
  });
}

export async function getHouseAccount(accountType: string, currency = "GBP") {
  return db.account.findFirst({
    where: { userId: null, accountType, currency }
  });
}

export async function getUserBalances(userId: number, currency = "GBP") {
  const accs = await db.account.findMany({
    where: { userId, currency }
  });
  return accs.reduce<Record<string, bigint>>((acc, a) => {
    acc[a.accountType] = a.balanceMinor;
    return acc;
  }, {});
}

/** Reconcile: assert snapshot == sum(entries) for every account. Runs nightly in prod. */
export async function reconcile(): Promise<{ ok: boolean; drifts: Array<{ accountId: number; snapshot: bigint; computed: bigint }> }> {
  const accs = await db.account.findMany();
  const drifts: Array<{ accountId: number; snapshot: bigint; computed: bigint }> = [];
  for (const a of accs) {
    const entries = await db.ledgerEntry.findMany({
      where: { accountId: a.id },
      select: { amountMinor: true }
    });
    const sum = entries.reduce((s, e) => s + e.amountMinor, 0n);
    if (sum !== a.balanceMinor) {
      drifts.push({ accountId: a.id, snapshot: a.balanceMinor, computed: sum });
    }
  }
  return { ok: drifts.length === 0, drifts };
}
