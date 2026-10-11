import { NextResponse } from "next/server";
import { resolveMobileUser } from "@/lib/mobile-auth";
import { applySessionStart, applySessionEnd, applyPayment } from "@/lib/mobile-sync";
import { readJsonCapped } from "@/lib/http";

export const dynamic = "force-dynamic";

// Up to 200 actions, some carrying a base64 transfer screenshot (~1MB each).
const MAX_SYNC_BYTES = 8 * 1024 * 1024;

// Drains the worker app's offline action queue. Each action is idempotent via clientRef.
export async function POST(req: Request) {
  const user = await resolveMobileUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const parsed = await readJsonCapped<{ actions?: Record<string, unknown>[] }>(req, MAX_SYNC_BYTES);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  const body = parsed.data;
  const actions = Array.isArray(body?.actions) ? body!.actions : [];

  const results: unknown[] = [];
  for (const a of actions.slice(0, 200)) {
    try {
      if (a.type === "session_start") results.push(await applySessionStart(user.id, a));
      else if (a.type === "session_end") results.push(await applySessionEnd(user.id, a));
      else if (a.type === "payment") results.push(await applyPayment(user.id, a));
      else results.push({ clientRef: a.clientRef, ok: false, error: "unknown_type" });
    } catch (e) {
      results.push({ clientRef: a.clientRef, ok: false, error: e instanceof Error ? e.message : "error" });
    }
  }
  return NextResponse.json({ ok: true, results });
}
