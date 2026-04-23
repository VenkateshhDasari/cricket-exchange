import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { getUserAccount } from "@/lib/ledger";

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ user: null, balanceMinor: "0" });
  const user = await db.user.findUnique({ where: { id: s.uid } });
  if (!user) return NextResponse.json({ user: null, balanceMinor: "0" });
  const main = await getUserAccount(user.id, "user_main");
  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      kycStatus: user.kycStatus,
      kycTier: user.kycTier
    },
    balanceMinor: (main?.balanceMinor ?? 0n).toString()
  });
}
