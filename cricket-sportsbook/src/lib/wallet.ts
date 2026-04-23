import { db } from "./db";
import { executeTransfer, getHouseAccount, getUserAccount } from "./ledger";
import { audit } from "./audit";

/**
 * Mock payment gateway. In production, replace with Truelayer / Worldpay / Adyen.
 * All flows return synchronously for now; real integration has webhooks + intents.
 */

export async function mockDeposit(userId: number, amountMinor: bigint, method = "mock_card") {
  if (amountMinor <= 0n) throw new Error("amount must be > 0");

  // Enforce deposit limits (UK RG).
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("user not found");

  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekStart = new Date(now);
  weekStart.setDate(now.getDate() - now.getDay());
  weekStart.setHours(0, 0, 0, 0);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const sums = async (since: Date) => {
    const r = await db.paymentIntent.aggregate({
      _sum: { amountMinor: true },
      where: {
        userId,
        direction: "DEPOSIT",
        status: "SUCCEEDED",
        createdAt: { gte: since }
      }
    });
    return r._sum.amountMinor ?? 0n;
  };
  const today = await sums(dayStart);
  const week = await sums(weekStart);
  const month = await sums(monthStart);

  if (today + amountMinor > user.dailyDepositLimit)
    throw new Error("daily deposit limit reached");
  if (week + amountMinor > user.weeklyDepositLimit)
    throw new Error("weekly deposit limit reached");
  if (month + amountMinor > user.monthlyDepositLimit)
    throw new Error("monthly deposit limit reached");

  const intent = await db.paymentIntent.create({
    data: {
      userId,
      direction: "DEPOSIT",
      amountMinor,
      method,
      status: "SUCCEEDED",
      gatewayRef: `mock_${Date.now()}`
    }
  });

  const pgSuspense = await getHouseAccount("pg_suspense");
  const userMain = await getUserAccount(userId, "user_main");
  if (!pgSuspense || !userMain) throw new Error("accounts missing");

  await executeTransfer({
    txType: "deposit",
    idempotencyKey: `deposit:${intent.id}`,
    referenceType: "payment",
    referenceId: intent.id,
    createdBy: `user:${userId}`,
    legs: [
      // Money enters from "outside" — credit pg_suspense first (positive), then
      // move pg_suspense → user_main. Two separate transfers? Simpler to model as:
      // we say pg_suspense -= amount (goes negative briefly, conceptually =
      // "owed by the payment processor"), user_main += amount.
      // In prod, a separate "pg_settlement" transfer covers the pg_suspense reimbursement.
      { accountId: pgSuspense.id, amountMinor: -amountMinor },
      { accountId: userMain.id, amountMinor }
    ]
  });

  await audit({
    actorType: "USER",
    actorId: userId,
    action: "wallet.deposit",
    subjectType: "payment_intent",
    subjectId: intent.id,
    metadata: { amount: amountMinor.toString(), method }
  });

  return intent;
}

export async function mockWithdraw(userId: number, amountMinor: bigint, method = "mock_bank") {
  if (amountMinor <= 0n) throw new Error("amount must be > 0");
  const main = await getUserAccount(userId, "user_main");
  if (!main) throw new Error("wallet not found");
  if (main.balanceMinor < amountMinor) throw new Error("insufficient balance");

  // In prod: KYC verified, name match, fraud check, 24h hold on first withdrawal.
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || user.kycStatus !== "VERIFIED") {
    throw new Error("KYC verification required for withdrawals");
  }

  const intent = await db.paymentIntent.create({
    data: {
      userId,
      direction: "WITHDRAWAL",
      amountMinor,
      method,
      status: "SUCCEEDED",
      gatewayRef: `mock_${Date.now()}`
    }
  });

  const pgSuspense = await getHouseAccount("pg_suspense");
  if (!pgSuspense) throw new Error("pg_suspense missing");

  await executeTransfer({
    txType: "withdrawal",
    idempotencyKey: `withdraw:${intent.id}`,
    referenceType: "payment",
    referenceId: intent.id,
    createdBy: `user:${userId}`,
    legs: [
      { accountId: main.id, amountMinor: -amountMinor },
      { accountId: pgSuspense.id, amountMinor }
    ]
  });

  await audit({
    actorType: "USER",
    actorId: userId,
    action: "wallet.withdraw",
    subjectType: "payment_intent",
    subjectId: intent.id,
    metadata: { amount: amountMinor.toString(), method }
  });

  return intent;
}

export async function listTransactions(userId: number, limit = 50) {
  // Fetch via user's accounts' ledger entries.
  const accs = await db.account.findMany({ where: { userId } });
  const accIds = accs.map((a) => a.id);
  if (accIds.length === 0) return [];
  const entries = await db.ledgerEntry.findMany({
    where: { accountId: { in: accIds } },
    include: { tx: true, account: true },
    orderBy: { createdAt: "desc" },
    take: limit
  });
  return entries.map((e) => ({
    id: e.id,
    txId: e.txId,
    txType: e.tx.txType,
    accountType: e.account.accountType,
    amountMinor: e.amountMinor.toString(),
    currency: e.currency,
    createdAt: e.createdAt,
    referenceType: e.tx.referenceType,
    referenceId: e.tx.referenceId
  }));
}
