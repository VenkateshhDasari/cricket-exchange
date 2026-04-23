import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const s = await requireAdmin();
    const { id } = await ctx.params;
    const { action, kycStatus, status } = await req.json();
    const data: any = {};
    if (action === "set_kyc" && kycStatus) {
      data.kycStatus = kycStatus;
      if (kycStatus === "VERIFIED") data.kycTier = 2;
    }
    if (action === "set_status" && status) {
      data.status = status;
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "no-op" }, { status: 400 });
    }
    await db.user.update({ where: { id: Number(id) }, data });
    await audit({
      actorType: "ADMIN",
      actorId: s.uid,
      action: `user.${action}`,
      subjectType: "user",
      subjectId: Number(id),
      metadata: data
    });
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: err?.status ?? 500 });
  }
}
