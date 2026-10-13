"use server";

// Public (unauthenticated) endpoints for the landing page.
// Returns ONLY what a customer needs to pay their own order — no PII.

import { prisma } from "@/lib/prisma";
import { startOnlinePayment } from "@/lib/online-payment";
import { invoiceRemaining } from "@/lib/invoice-balance";

export interface PublicOrder {
  id: string;
  code: string;
  device: string;
  totalAmount: number;
  paidAmount: number;
  depositApplied: number;
  remaining: number;
  status: string;
  createdAt: string;
}

// Normalize Persian/Arabic digits → Latin so the customer can type either.
function normalizeCode(s: string): string {
  return s
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .trim();
}

export async function lookupOrder(rawCode: string): Promise<PublicOrder | null> {
  const code = normalizeCode(rawCode ?? "");
  // Only match the human-readable invoice code (not internal ids / sessionIds).
  if (!code || code.length < 3) return null;

  const invoice = await prisma.invoice.findFirst({
    where: { OR: [{ code }, { code: code.toUpperCase() }] },
    include: { session: { include: { device: { select: { name: true } } } } },
  });
  if (!invoice) return null;

  const remaining = invoiceRemaining(invoice);
  return {
    id: invoice.id,
    code: invoice.code,
    device: invoice.session.device.name,
    totalAmount: invoice.totalAmount,
    paidAmount: invoice.paidAmount,
    depositApplied: invoice.depositApplied,
    remaining,
    status: invoice.status,
    createdAt: invoice.createdAt.toISOString(),
  };
}

// Start an online payment for an unpaid order via the configured gateway,
// returning the gateway URL to redirect the customer to.
export async function startPublicPayment(
  invoiceId: string,
): Promise<{ url?: string; error?: string }> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: { session: { select: { createdById: true } } },
  });
  if (!invoice) return { error: "سفارش یافت نشد" };

  const remaining = invoiceRemaining(invoice);
  if (remaining <= 0) return { error: "این سفارش قبلاً تسویه شده است" };

  return startOnlinePayment({
    invoiceId,
    amountToman: remaining,
    createdById: invoice.session.createdById,
  });
}
