import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { dayaVerify } from "@/lib/daya";
import { dayaKey, settleOnlinePayment, markPaymentFailed } from "@/lib/online-payment";

export const dynamic = "force-dynamic";

// Daya redirects the browser here: ?status=success&orderId=..&paymentId=..&refId=..&sign=..
// We NEVER trust the redirect alone — we verify server-side before settling.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const orderId = url.searchParams.get("orderId");
  const status = url.searchParams.get("status");

  // Redirect base must be the PUBLIC site, not the container's internal origin.
  const settings = await getSettings();
  const base = (settings.siteUrl || url.origin).replace(/\/$/, "");

  const fail = (code?: string) =>
    NextResponse.redirect(`${base}/pay?${code ? `order=${encodeURIComponent(code)}&` : ""}pay=failed`);
  const ok = (code: string) =>
    NextResponse.redirect(`${base}/pay?order=${encodeURIComponent(code)}&pay=success`);

  if (!orderId) return fail();

  const payment = await prisma.payment.findUnique({
    where: { id: orderId },
    include: { invoice: true },
  });
  if (!payment || !payment.invoice) return fail();
  const code = payment.invoice.code;

  if (payment.status === "completed") return ok(code); // already settled (webhook beat us)
  if (status === "failed") {
    await markPaymentFailed(payment.id);
    return fail(code);
  }

  const v = await dayaVerify({ key: dayaKey(settings.dayaPayKey), orderId });

  // Authoritative: only settle on PAID and a matching amount.
  if (!v.paid || (v.amountToman != null && Math.abs(v.amountToman - payment.amount) > 1)) {
    await markPaymentFailed(payment.id);
    return fail(code);
  }

  await settleOnlinePayment(payment.id, { refId: v.refId });
  return ok(code);
}
