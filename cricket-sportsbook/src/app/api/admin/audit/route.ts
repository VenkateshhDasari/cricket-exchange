import { NextResponse } from "next/server";
import { db, jsonable } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export async function GET() {
  try {
    await requireAdmin();
    const events = await db.auditEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { actor: { select: { email: true } } }
    });
    return NextResponse.json(jsonable({ events }));
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: err?.status ?? 500 });
  }
}
