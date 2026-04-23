import { NextResponse } from "next/server";
import { db, toMinor } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { executeTransfer, ensureHouseAccounts, ensureUserAccounts, getHouseAccount, getUserAccount } from "@/lib/ledger";
import { audit } from "@/lib/audit";

/**
 * Admin-grants coins to a user. Creates a ledger transaction:
 *   house_liability  -= amount
 *   user_main        += amount
 * with reference "admin_grant" so it shows up clearly in user history.
 *
 * body: { amount: number, reason?: string }
 * amount is in whole coins; we store minor units (x100).
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const s = await requireAdmin();
    const { id } = await ctx.params;
    const userId = Number(id);

    const body = await req.json();
    const amount = Number(body.amount);
    const reason = (body.reason ?? "").toString().slice(0, 200);

    if (!Number.isFinite(amount) || amount === 0) {
      return NextResponse.json({ error: "amount must be a non-zero number" }, { status: 400 });
    }
    // allow positive (grant) or negative (debit/adjustment)
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) return NextResponse.json({ error: "user not found" }, { status: 404 });

    await ensureHouseAccounts();
    await ensureUserAccounts(userId);

    const houseLiability = await getHouseAccount("house_liability");
    const userMain = await getUserAccount(userId, "user_main");
    if (!houseLiability || !userMain) return NextResponse.json({ error: "accounts missing" }, { status: 500 });

    const minor = toMinor(Math.abs(amount));
    const sign = amount >= 0 ? 1n : -1n;

    // If debiting (negative grant), make sure user has enough main balance.
    if (sign < 0n && userMain.balanceMinor < minor) {
      return NextResponse.json({ error: "insufficient user balance for debit" }, { status: 400 });
    }

    const idem = `admin_grant:${userId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    const result = await executeTransfer({
      txType: amount >= 0 ? "admin_grant" : "admin_debit",
      idempotencyKey: idem,
      referenceType: "admin_grant",
      referenceId: s.uid,
      createdBy: `admin:${s.uid}`,
      legs: [
        { accountId: houseLiability.id, amountMinor: -(sign * minor) },
        { accountId: userMain.id, amountMinor: sign * minor }
      ]
    });

    await audit({
      actorType: "ADMIN",
      actorId: s.uid,
      action: amount >= 0 ? "user.coins_granted" : "user.coins_debited",
      subjectType: "user",
      subjectId: userId,
      metadata: { amount, reason, txId: result.txId }
    });

    return NextResponse.json({
      ok: true,
      txId: result.txId,
      newBalanceMinor: (await getUserAccount(userId, "user_main"))?.balanceMinor.toString() ?? "0"
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? "failed" }, { status: err?.status ?? 500 });
  }
}
