"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { calculateSplit } from "@/lib/pricing";
import { startOnlinePayment } from "@/lib/online-payment";
import { getSettings } from "@/lib/settings";
import { pcposSale } from "@/lib/pcpos";
import {recordMobilePayment} from "@/lib/mobile-sync";
import { invoiceRemaining } from "@/lib/invoice-balance";

// A receipt screenshot (base64 data URL) — cap so it can't bloat the DB row.
const MAX_PROOF_IMAGE_CHARS = 1_400_000;

export async function recordPayment(input: {
  invoiceId: string;
  amount: number;
  method: "cash" | "transfer" | "card" | "online" | "wallet";
  customerId?: string;
  reference?: string;
  notes?: string;
  proofImage?: string | null;
}) {
  const user = await requireUser();
  const invoice = await prisma.invoice.findUnique({ where: { id: input.invoiceId } });
  if (!invoice) throw new Error("INVOICE_NOT_FOUND");
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > invoiceRemaining(invoice)) {
    throw new Error("INVALID_PAYMENT_AMOUNT");
  }

  let proofImage =
    typeof input.proofImage === "string" && input.proofImage.startsWith("data:") ? input.proofImage : null;
  if (proofImage && proofImage.length > MAX_PROOF_IMAGE_CHARS) throw new Error("PROOF_IMAGE_TOO_LARGE");

  await recordMobilePayment(user.id,invoice.id,{...input,comment:input.notes,proofImage},false)
  const {paidAmount:paid,status}=await prisma.invoice.findUniqueOrThrow({where:{id:invoice.id}})
  revalidatePath(`/invoices/${invoice.id}`);
  revalidatePath(`/sessions/${invoice.sessionId}`);
  revalidatePath(`/worker/sessions/${invoice.sessionId}`);
  revalidatePath("/panel");
  revalidatePath("/worker");
  return { paid, status };
}

// Charge the physical Saman Kish PC-POS terminal for the given amount.
// On success the card payment is recorded automatically with the terminal's
// reference (RRN). Returns { ok, error? } so the UI can show the terminal result.
export async function chargeCardTerminal(input: {
  invoiceId: string;
  amount: number;
  customerId?: string;
}): Promise<{ ok: boolean; error?: string; refId?: string }> {
  const user = await requireUser();
  const settings = await getSettings();
  if (!settings.pcposEnabled) return { ok: false, error: "درگاه کارتخوان فعال نیست" };

  const invoice = await prisma.invoice.findUnique({ where: { id: input.invoiceId } });
  if (!invoice) return { ok: false, error: "فاکتور یافت نشد" };

  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "مبلغ نامعتبر است" };
  if (amount > invoiceRemaining(invoice)) return { ok: false, error: "مبلغ از مانده فاکتور بیشتر است" };

  const sale = await pcposSale({
    creds: {
      username: settings.pcposUsername,
      password: settings.pcposPassword,
      terminalId: settings.pcposTerminalId,
    },
    amountToman: amount,
    resNum: invoice.code,
  });
  if (!sale.ok) return { ok: false, error: sale.error ?? "تراکنش کارتخوان ناموفق بود" };

  await recordMobilePayment(user.id,invoice.id,{amount,customerId:input.customerId,method:"card",reference:sale.refId,comment:"کارتخوان سامان‌کیش"},false)
  revalidatePath(`/invoices/${invoice.id}`);
  revalidatePath(`/sessions/${invoice.sessionId}`);
  revalidatePath(`/worker/sessions/${invoice.sessionId}`);
  revalidatePath("/panel");
  revalidatePath("/worker");
  return { ok: true, refId: sale.refId };
}

export async function applySplitPayment(input: {
  invoiceId: string;
  type: "equal" | "percentage" | "manual";
  parts: { customerId?: string; displayName?: string; percent?: number; amount?: number }[];
}) {
  await requireUser();
  const invoice = await prisma.invoice.findUnique({ where: { id: input.invoiceId } });
  if (!invoice) throw new Error("INVOICE_NOT_FOUND");

  const splits = calculateSplit({
    total: invoice.totalAmount,
    type: input.type,
    parts: input.parts.map((p, i) => ({
      id: p.customerId ?? `walk-${i}`,
      percent: p.percent,
      amount: p.amount,
    })),
  });

  // Update sessionPlayer share amounts
  for (let i = 0; i < input.parts.length; i++) {
    const part = input.parts[i];
    const split = splits[i];
    if (part.customerId) {
      await prisma.sessionPlayer.updateMany({
        where: { sessionId: invoice.sessionId, customerId: part.customerId },
        data: {
          shareType: input.type,
          sharePercent: part.percent ?? 0,
          shareAmount: split.amount,
        },
      });
    }
  }

  revalidatePath(`/invoices/${input.invoiceId}`);
  return splits;
}

export async function generatePaymentLink(input: {
  invoiceId: string;
  amount: number;
  customerId?: string;
}) {
  const user = await requireUser();
  const r = await startOnlinePayment({
    invoiceId: input.invoiceId,
    amountToman: input.amount,
    customerId: input.customerId,
    createdById: user.id,
  });
  if (r.error || !r.url) {
    throw new Error(r.error ?? "خطا در ایجاد لینک پرداخت");
  }
  revalidatePath(`/invoices/${input.invoiceId}`);
  return { url: r.url };
}
