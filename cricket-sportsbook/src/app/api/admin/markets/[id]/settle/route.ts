import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { settleMarket, voidMarket } from "@/lib/betEngine";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const s = await requireAdmin();
    const { id } = await ctx.params;
    const marketId = Number(id);
    const body = await req.json();
    const { action, winningSelectionId, reason } = body;

    if (action === "settle") {
      if (!winningSelectionId) {
        return NextResponse.json({ error: "winningSelectionId required" }, { status: 400 });
      }
      await settleMarket(marketId, Number(winningSelectionId), s.uid);
    } else if (action === "void") {
      await voidMarket(marketId, s.uid, reason ?? "void");
    } else {
      return NextResponse.json({ error: "unknown action" }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: err?.status ?? 500 });
  }
}
