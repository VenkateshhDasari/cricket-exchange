import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { computeMatchPosition } from "@/lib/position";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return NextResponse.json({ position: {} });
  const { id } = await ctx.params;
  const matchId = Number(id);
  if (!Number.isFinite(matchId)) return NextResponse.json({ error: "invalid" }, { status: 400 });

  const pos = await computeMatchPosition(s.uid, matchId);
  // Serialize BigInts
  const out: Record<string, Record<string, string>> = {};
  for (const [mid, sels] of Object.entries(pos)) {
    out[mid] = {};
    for (const [sid, v] of Object.entries(sels)) {
      out[mid][sid] = (v as bigint).toString();
    }
  }
  return NextResponse.json({ position: out });
}
