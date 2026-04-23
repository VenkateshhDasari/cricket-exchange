import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const s = await requireAdmin();
    const { id } = await ctx.params;
    const { status } = await req.json();
    const allowed = ["SCHEDULED", "IN_PLAY", "COMPLETED", "ABANDONED", "VOID"];
    if (!allowed.includes(status)) {
      return NextResponse.json({ error: "invalid status" }, { status: 400 });
    }
    await db.match.update({ where: { id: Number(id) }, data: { status } });
    await audit({
      actorType: "ADMIN",
      actorId: s.uid,
      action: "match.status_changed",
      subjectType: "match",
      subjectId: Number(id),
      metadata: { status }
    });
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: err?.status ?? 500 });
  }
}
