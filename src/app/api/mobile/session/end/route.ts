import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMobileUser } from "@/lib/mobile-auth";
import { applySessionEnd } from "@/lib/mobile-sync";
import { readJsonCapped } from "@/lib/http";

export const dynamic = "force-dynamic";

// Online end: closes the session server-side (authoritative total) and returns the
// invoice + the players in it, so the app can show the real amount and let the
// worker collect from the people present. Falls back to the offline queue when there's no net.
export async function POST(req: Request) {
  const user = await resolveMobileUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const parsed = await readJsonCapped<{ sessionClientRef?: string; sessionId?: string }>(req, 16 * 1024);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  const body = parsed.data ?? {};

  let res;
  try {
    res = await applySessionEnd(user.id, { sessionClientRef: body.sessionClientRef, sessionId: body.sessionId });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "end_failed" }, { status: 400 });
  }
  if (!res?.invoiceId) return NextResponse.json({ ok: false, error: "no_invoice" }, { status: 400 });

  const inv = await prisma.invoice.findUnique({
    where: { id: res.invoiceId },
    select: {
      id: true, code: true, totalAmount: true, depositApplied: true, paidAmount: true, status: true,
      session: {
        select: {
          id: true, clientRef: true,
          device: { select: { name: true, label: true } },
          players: { select: { customer: { select: { id: true, fullName: true, phone: true, walletBalance: true } }, displayName: true } },
        },
      },
    },
  });
  if (!inv) return NextResponse.json({ ok: false, error: "no_invoice" }, { status: 400 });

  const players = inv.session.players.map((p) =>
    p.customer
      ? { id: p.customer.id, name: p.customer.fullName, phone: p.customer.phone, walletBalance: process.env.CHECKPOINT_V2 === "1" && user.role !== "manager" ? null : p.customer.walletBalance }
      : { id: null, name: p.displayName ?? "مهمان", phone: null, walletBalance: 0 },
  );

  return NextResponse.json({
    ok: true,
    invoice: {
      id: inv.id,
      code: inv.code,
      totalAmount: inv.totalAmount,
      paidAmount: inv.paidAmount,
      depositApplied: inv.depositApplied,
      remaining: Math.max(0, inv.totalAmount - inv.depositApplied - inv.paidAmount),
      status: inv.status,
      deviceName: inv.session.device.name,
    },
    players,
  });
}
