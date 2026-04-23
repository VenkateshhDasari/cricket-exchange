import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth";

async function logout() {
  await clearSessionCookie();
}

export async function POST() {
  await logout();
  return NextResponse.json({ ok: true });
}

export async function GET(req: Request) {
  await logout();
  return NextResponse.redirect(new URL("/login", req.url));
}
