import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { zibalVerify } from "@/lib/zibal";
import { settleOnlinePayment, markPaymentFailed } from "@/lib/online-payment";

export const dynamic = "force-dynamic";

// Zibal redirects here (GET) with ?success=1&status=..&trackId=..&orderId=..
export async function GET(req: Request) {
  const url = new URL(req.url);
  const trackId = url.searchParams.get("trackId");
  const success = url.searchParams.get("success");

  const settings = await getSettings();
  const base = (settings.siteUrl || url.origin).replace(/\/$/, "");

  const fail = (code?: string) =>
    NextResponse.redirect(`${base}/pay?${code ? `order=${encodeURIComponent(code)}&` : ""}pay=failed`);
  const ok = (code: string) =>
    NextResponse.redirect(`${base}/pay?order=${encodeURIComponent(code)}&pay=success`);

  if (!trackId) return fail();

  const payment = await prisma.payment.findFirst({
    where: { reference: trackId, method: "online" },
    include: { invoice: true },
    orderBy: { paidAt: "desc" },
  });
  if (!payment || !payment.invoice) return fail();
  const code = payment.invoice.code;

  if (payment.status === "completed") return ok(code);
  if (success !== "1") {
    await markPaymentFailed(payment.id);
    return fail(code);
  }

  const v = await zibalVerify({ merchant: settings.zibalMerchant, trackId });
  if (!v.ok || (v.amountToman != null && Math.abs(v.amountToman - payment.amount) > 10)) {
    await markPaymentFailed(payment.id);
    return fail(code);
  }

  await settleOnlinePayment(payment.id, { refId: v.refNumber, cardNumber: v.cardNumber });
  return ok(code);
}
