import crypto from "crypto";
import { db } from "./db";

/**
 * UK compliance helpers — GAMSTOP mirror, age verification, self-exclusion, affordability.
 *
 * GAMSTOP is the UK's national self-exclusion scheme. Production integration uses
 * their API (contract + live feed) — here we mirror the check into our own
 * SelfExclusionRegistry for now. Swap `checkGamstop` for the real call.
 */

export function hashEmail(email: string): string {
  return crypto.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

export function hashPhone(phone: string): string {
  return crypto.createHash("sha256").update(phone.replace(/\D/g, "")).digest("hex");
}

export function hashNameDob(firstName: string, lastName: string, dob: Date): string {
  const key = `${firstName.trim().toLowerCase()}|${lastName.trim().toLowerCase()}|${dob.toISOString().slice(0, 10)}`;
  return crypto.createHash("sha256").update(key).digest("hex");
}

/** Returns excluded-until date if the identity is on any exclusion list. */
export async function checkSelfExclusion(identity: {
  email: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  dob?: Date;
}): Promise<Date | null> {
  const hashes = [hashEmail(identity.email)];
  if (identity.phone) hashes.push(hashPhone(identity.phone));
  if (identity.firstName && identity.lastName && identity.dob) {
    hashes.push(hashNameDob(identity.firstName, identity.lastName, identity.dob));
  }
  const now = new Date();
  const hits = await db.selfExclusionRegistry.findMany({
    where: {
      OR: [
        { emailHash: { in: hashes } },
        { phoneHash: { in: hashes } },
        { nameDobHash: { in: hashes } }
      ],
      excludedUntil: { gt: now }
    },
    orderBy: { excludedUntil: "desc" }
  });
  return hits[0]?.excludedUntil ?? null;
}

export async function recordSelfExclusion(
  userId: number,
  durationDays: number,
  source: "SELF" | "GAMSTOP" | "ADMIN" = "SELF"
) {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("user not found");
  const excludedUntil = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000);

  await db.user.update({
    where: { id: userId },
    data: { status: "SELF_EXCLUDED", selfExcludedUntil: excludedUntil }
  });

  await db.selfExclusionRegistry.upsert({
    where: { emailHash: hashEmail(user.email) },
    update: { excludedUntil, source },
    create: {
      emailHash: hashEmail(user.email),
      phoneHash: user.phone ? hashPhone(user.phone) : null,
      nameDobHash: hashNameDob(user.firstName, user.lastName, user.dob),
      excludedUntil,
      source
    }
  });

  await db.rgEvent.create({
    data: {
      userId,
      eventType: "self_exclude",
      metadata: JSON.stringify({ durationDays, source, excludedUntil: excludedUntil.toISOString() })
    }
  });
}

/**
 * Affordability: soft threshold check. If net deposits in last 30 days exceed
 * a threshold, flag for affordability review. UKGC / LCCP 3.4.
 */
export async function affordabilityCheck(userId: number): Promise<{
  deposits30d: bigint;
  withdrawals30d: bigint;
  netMinor: bigint;
  threshold: bigint;
  flagged: boolean;
}> {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const deps = await db.paymentIntent.aggregate({
    _sum: { amountMinor: true },
    where: { userId, direction: "DEPOSIT", status: "SUCCEEDED", createdAt: { gte: since } }
  });
  const wds = await db.paymentIntent.aggregate({
    _sum: { amountMinor: true },
    where: { userId, direction: "WITHDRAWAL", status: "SUCCEEDED", createdAt: { gte: since } }
  });
  const deposits30d = deps._sum.amountMinor ?? 0n;
  const withdrawals30d = wds._sum.amountMinor ?? 0n;
  const netMinor = deposits30d - withdrawals30d;
  const thresholdPounds = Number(process.env.AFFORDABILITY_CHECK_THRESHOLD_MONTHLY ?? "2000");
  const threshold = BigInt(Math.round(thresholdPounds * 100));
  return {
    deposits30d,
    withdrawals30d,
    netMinor,
    threshold,
    flagged: netMinor >= threshold
  };
}

/** Simple age gate from DOB. UK min age 18. */
export function meetsAgeRequirement(dob: Date): boolean {
  const age = (Date.now() - dob.getTime()) / (1000 * 60 * 60 * 24 * 365.25);
  return age >= 18;
}
