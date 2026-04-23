import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyPassword, signToken, setSessionCookie } from "@/lib/auth";
import { audit } from "@/lib/audit";

export async function POST(req: Request) {
  try {
    const { email, password } = await req.json();
    if (!email || !password) {
      return NextResponse.json({ error: "missing credentials" }, { status: 400 });
    }
    const user = await db.user.findUnique({ where: { email } });
    if (!user) return NextResponse.json({ error: "invalid credentials" }, { status: 401 });
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) return NextResponse.json({ error: "invalid credentials" }, { status: 401 });

    if (user.status === "SELF_EXCLUDED" || user.status === "CLOSED") {
      return NextResponse.json({ error: "account unavailable" }, { status: 403 });
    }

    const token = await signToken({
      uid: user.id,
      role: user.role as any,
      email: user.email,
      kycTier: user.kycTier
    });
    await setSessionCookie(token);

    await db.user.update({
      where: { id: user.id },
      data: { sessionStartedAt: new Date() }
    });

    await audit({
      actorType: "USER",
      actorId: user.id,
      action: "user.login",
      metadata: {}
    });

    return NextResponse.json({ ok: true, role: user.role });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? "failed" }, { status: 500 });
  }
}
