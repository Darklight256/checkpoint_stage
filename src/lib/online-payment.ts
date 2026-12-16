import {recognize} from "./v2/club"
// Provider-agnostic online payment helpers shared by server actions and the
// gateway return/callback/webhook routes. Not a "use server" module.

import { prisma } from "./prisma";
import { getSettings } from "./settings";
import { dayaCreate } from "./daya";
import { zibalRequest } from "./zibal";
import { invoiceStatus } from "./invoice-balance";

export function dayaKey(settingsKey: string): string {
  return process.env.DAYA_PAY_KEY || settingsKey || "";
}

interface StartInput {
  invoiceId: string;
  amountToman: number;
  customerId?: string;
  createdById: string;
}

// Create a pending payment and return the gateway redirect URL.
export async function startOnlinePayment(input: StartInput): Promise<{ url?: string; error?: string }> {
  const settings = await getSettings();
  const provider = settings.paymentProvider;
  if (provider === "none") {
    return { error: "درگاه پرداخت آنلاین فعال نیست. لطفاً حضوری پرداخت کنید." };
  }

  const invoice = await prisma.invoice.findUnique({
    where: { id: input.invoiceId },
    select: { code: true, sessionId: true, customerPhone: true, totalAmount: true, depositApplied: true, paidAmount: true },
  });
  if (!invoice) return { error: "فاکتور یافت نشد" };
  if (!Number.isFinite(input.amountToman) || input.amountToman <= 0 || input.amountToman > invoice.totalAmount - invoice.depositApplied - invoice.paidAmount) {
    return { error: "مبلغ از مانده فاکتور بیشتر است" };
  }

  const siteUrl = settings.siteUrl.replace(/\/$/, "");
  const description = `پرداخت فاکتور ${invoice.code} — ${settings.shopName}`;

  // Create the pending payment first — its id is the gateway orderId.
  const payment = await prisma.payment.create({
    data: {
      sessionId: invoice.sessionId,
      invoiceId: input.invoiceId,
      customerId: input.customerId,
      amount: input.amountToman,
      method: "online",
      status: "pending",
      createdById: input.createdById,
    },
  });

  if (provider === "daya") {
    const key = dayaKey(settings.dayaPayKey);
    if (!key) {
      await markPaymentFailed(payment.id);
      return { error: "کلید درگاه دایا تنظیم نشده است" };
    }
    const r = await dayaCreate({
      key,
      amountToman: input.amountToman,
      orderId: payment.id,
      returnUrl: `${siteUrl}/pay/return`,
      description,
      mobile: invoice.customerPhone ?? undefined,
    });
    if (r.alreadyPaid) {
      await settleOnlinePayment(payment.id, {});
      return { error: "این سفارش قبلاً پرداخت شده است" };
    }
    if (!r.ok || !r.paymentUrl) {
      await markPaymentFailed(payment.id);
      return { error: r.error ?? "خطا در اتصال به درگاه دایا" };
    }
    await prisma.payment.update({
      where: { id: payment.id },
      data: { reference: r.paymentId ?? payment.id, link: r.paymentUrl },
    });
    return { url: r.paymentUrl };
  }

  // ── Zibal ──
  if (!settings.zibalMerchant) {
    await markPaymentFailed(payment.id);
    return { error: "مرچنت زیبال تنظیم نشده است" };
  }
  const z = await zibalRequest({
    merchant: settings.zibalMerchant,
    amountToman: input.amountToman,
    callbackUrl: `${siteUrl}/pay/callback`,
    orderId: payment.id,
    description,
    mobile: invoice.customerPhone ?? undefined,
  });
  if (!z.ok || !z.trackId || !z.payUrl) {
    await markPaymentFailed(payment.id);
    return { error: z.message ?? "خطا در اتصال به درگاه زیبال" };
  }
  await prisma.payment.update({
    where: { id: payment.id },
    data: { reference: z.trackId, link: z.payUrl },
  });
  return { url: z.payUrl };
}

// Idempotently mark a pending payment as completed and recompute the invoice.
export async function settleOnlinePayment(
  paymentId: string,
  opts: { refId?: string; cardNumber?: string },
): Promise<{ ok: boolean; invoiceCode?: string }> {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { invoice: true },
  });
  if (!payment || !payment.invoice || !payment.invoiceId) return { ok: false };
  if (payment.status === "completed") {
    return { ok: true, invoiceCode: payment.invoice.code }; // idempotent
  }

  await prisma.$transaction(async (tx) => {
    const claim=await tx.payment.updateMany({
      where: { id: payment.id,status:"pending" },
      data: {
        status: "completed",
        paidAt: new Date(),
        reference: opts.refId ?? payment.reference,
        notes: opts.cardNumber ? `کارت: ${opts.cardNumber.slice(-4)}` : payment.notes,
      },
    });
    if(!claim.count)return;
    const agg = await tx.payment.aggregate({
      where: { invoiceId: payment.invoiceId!, status: "completed" },
      _sum: { amount: true },
    });
    const paid = agg._sum.amount ?? 0;
    const status = invoiceStatus(payment.invoice!, paid);
    await tx.invoice.update({
      where: { id: payment.invoiceId! },
      data: { paidAmount: paid, status },
    });
    if(status==="paid"&&paid+payment.invoice!.depositApplied===payment.invoice!.totalAmount)await recognize(tx,payment.invoiceId!,payment.createdById);
  });
  return { ok: true, invoiceCode: payment.invoice.code };
}

export async function markPaymentFailed(paymentId: string): Promise<void> {
  await prisma.payment
    .updateMany({ where: { id: paymentId,status:"pending" }, data: { status: "failed" } })
    .catch(() => {});
}
