import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashPassword, signToken, setSessionCookie } from "@/lib/auth";
import { checkSelfExclusion, meetsAgeRequirement } from "@/lib/compliance";
import { ensureUserAccounts } from "@/lib/ledger";
import { audit } from "@/lib/audit";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, password, firstName, lastName, dob, phone, postcode } = body;

    if (!email || !password || !firstName || !lastName || !dob) {
      return NextResponse.json({ error: "missing fields" }, { status: 400 });
    }
    const dobDate = new Date(dob);
    if (!meetsAgeRequirement(dobDate)) {
      return NextResponse.json({ error: "You must be 18 or over." }, { status: 403 });
    }

    const excluded = await checkSelfExclusion({
      email, phone, firstName, lastName, dob: dobDate
    });
    if (excluded) {
      return NextResponse.json(
        { error: "This identity is self-excluded from gambling." },
        { status: 403 }
      );
    }

    const existing = await db.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json({ error: "email already registered" }, { status: 409 });
    }

    const user = await db.user.create({
      data: {
        email,
        passwordHash: await hashPassword(password),
        firstName,
        lastName,
        dob: dobDate,
        phone: phone || null,
        postcode: postcode || null,
        countryCode: "GB",
        role: "USER",
        kycStatus: "UNVERIFIED"
      }
    });
    await ensureUserAccounts(user.id);

    const token = await signToken({
      uid: user.id,
      role: "USER",
      email: user.email,
      kycTier: user.kycTier
    });
    await setSessionCookie(token);

    await audit({
      actorType: "USER",
      actorId: user.id,
      action: "user.registered",
      subjectType: "user",
      subjectId: user.id,
      metadata: { email }
    });

    return NextResponse.json({ ok: true, userId: user.id });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? "failed" }, { status: 500 });
  }
}
