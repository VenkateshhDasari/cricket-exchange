import { NextResponse } from "next/server";
import { db, jsonable } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";

export async function GET() {
  try {
    await requireAdmin();
    const users = await db.user.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: {
        accounts: { where: { accountType: "user_main" } },
        _count: { select: { bets: true } }
      }
    });
    return NextResponse.json(jsonable({ users }));
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: err?.status ?? 500 });
  }
}
