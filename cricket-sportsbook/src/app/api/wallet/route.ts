import { NextResponse } from "next/server";
import { db, jsonable } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { getUserBalances } from "@/lib/ledger";
import { listTransactions } from "@/lib/wallet";

export async function GET() {
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const balances = await getUserBalances(s.uid);
  const txns = await listTransactions(s.uid, 50);
  return NextResponse.json(
    jsonable({
      balances: Object.fromEntries(
        Object.entries(balances).map(([k, v]) => [k, (v as bigint).toString()])
      ),
      transactions: txns
    })
  );
}
