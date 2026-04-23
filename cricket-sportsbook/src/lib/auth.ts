import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { db } from "./db";

const SECRET = new TextEncoder().encode(process.env.JWT_SECRET || "dev-secret");
const COOKIE_NAME = "sb_session";
const TOKEN_TTL_SECONDS = 60 * 60 * 8; // 8h

export type SessionPayload = {
  uid: number;
  role: "USER" | "ADMIN" | "TRADER";
  email: string;
  kycTier: number;
};

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function signToken(payload: SessionPayload): Promise<string> {
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_TTL_SECONDS}s`)
    .sign(SECRET);
}

export async function verifyToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET);
    return payload as unknown as SessionPayload;
  } catch {
    return null;
  }
}

/** Read current session from cookies — server-side only. */
export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;
  return verifyToken(token);
}

export async function requireUser(): Promise<SessionPayload> {
  const s = await getSession();
  if (!s) throw new AuthError("unauthorised", 401);
  return s;
}

export async function requireAdmin(): Promise<SessionPayload> {
  const s = await requireUser();
  if (s.role !== "ADMIN" && s.role !== "TRADER") {
    throw new AuthError("forbidden", 403);
  }
  return s;
}

export class AuthError extends Error {
  constructor(public message: string, public status = 401) {
    super(message);
  }
}

export async function setSessionCookie(token: string) {
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: TOKEN_TTL_SECONDS,
    secure: process.env.NODE_ENV === "production"
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

/** Check user is 18+ and not self-excluded. UK rules. */
export async function checkEligibility(userId: number): Promise<
  { ok: true } | { ok: false; reason: string }
> {
  const u = await db.user.findUnique({ where: { id: userId } });
  if (!u) return { ok: false, reason: "user not found" };
  if (u.status === "SELF_EXCLUDED") return { ok: false, reason: "self-excluded" };
  if (u.status === "FROZEN") return { ok: false, reason: "account frozen" };
  if (u.status === "CLOSED") return { ok: false, reason: "account closed" };
  if (u.selfExcludedUntil && u.selfExcludedUntil > new Date()) {
    return { ok: false, reason: "self-excluded until " + u.selfExcludedUntil.toISOString() };
  }
  const age = yearsBetween(u.dob, new Date());
  if (age < 18) return { ok: false, reason: "under 18" };
  return { ok: true };
}

export function yearsBetween(a: Date, b: Date): number {
  const ms = b.getTime() - a.getTime();
  return ms / (1000 * 60 * 60 * 24 * 365.25);
}
