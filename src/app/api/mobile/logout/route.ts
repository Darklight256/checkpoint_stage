import { NextResponse } from "next/server";
import { revokeMobileToken } from "@/lib/mobile-auth";

export const dynamic = "force-dynamic";

// Signs out a single device by deleting its bearer token.
export async function POST(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m) await revokeMobileToken(m[1].trim());
  return NextResponse.json({ ok: true });
}
