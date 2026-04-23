import { PrismaClient } from "@prisma/client";

// Next.js dev-mode module-reload safe singleton.
const g = globalThis as unknown as { _prisma?: PrismaClient; _pragmaApplied?: boolean };
export const db =
  g._prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
  });
if (process.env.NODE_ENV !== "production") g._prisma = db;

// Apply SQLite tuning once per process. WAL + busy_timeout let us handle
// bursts of concurrent writes instead of failing with SQLITE_BUSY.
if (!g._pragmaApplied) {
  g._pragmaApplied = true;
  (async () => {
    try {
      await db.$queryRawUnsafe("PRAGMA journal_mode = WAL");
      await db.$queryRawUnsafe("PRAGMA busy_timeout = 15000");
      await db.$queryRawUnsafe("PRAGMA synchronous = NORMAL");
    } catch { /* non-sqlite backend — ignore */ }
  })();
}

// Helper: safe BigInt → string JSON serialization for API routes.
export function jsonable<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v))
  );
}

export function toMinor(pounds: number | string): bigint {
  const n = typeof pounds === "string" ? Number(pounds) : pounds;
  if (!Number.isFinite(n) || n < 0) throw new Error("invalid amount");
  return BigInt(Math.round(n * 100));
}

export function fromMinor(minor: bigint | number | string | null | undefined): number {
  if (minor === null || minor === undefined) return 0;
  return Number(BigInt(minor as any)) / 100;
}

export function formatGBP(minor: bigint | number | string | null | undefined): string {
  const v = fromMinor(minor);
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP"
  }).format(v);
}
