import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { verifyDayaSign } from "@/lib/daya";
import { dayaKey, settleOnlinePayment } from "@/lib/online-payment";

export const dynamic = "force-dynamic";

// Daya server-to-server webhook (signed). Best-effort confirmation; settlement
// is idempotent so it composes safely with the /pay/return verify path.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ ok: false }, { status: 400 });

  const settings = await getSettings();
  const key = dayaKey(settings.dayaPayKey);
  if (!key || !verifyDayaSign(body, key)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  if (body.status === "PAID" && body.orderId) {
    const payment = await prisma.payment.findUnique({
      where: { id: String(body.orderId) },
    });
    const amountOk =
      body.amountToman == null ||
      (payment != null && Math.abs(Number(body.amountToman) - payment.amount) <= 1);
    if (payment && amountOk) {
      await settleOnlinePayment(payment.id, {
        refId: body.refId != null ? String(body.refId) : undefined,
      });
    }
  }

  return NextResponse.json({ ok: true });
}
