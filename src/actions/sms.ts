"use server";

import { requireUser, requireManager } from "@/lib/auth";
import { sendInvoiceSms, sendPaymentLinkSms, sendSms } from "@/lib/kavenegar";
import { revalidatePath } from "next/cache";

export async function sendInvoice(invoiceId: string, customMessage?: string) {
  await requireUser();
  const result = await sendInvoiceSms(invoiceId, customMessage);
  revalidatePath(`/invoices/${invoiceId}`);
  return result;
}

export async function sendPaymentLink(input: {
  invoiceId: string;
  link: string;
  amount: number;
  phone?: string;
}) {
  await requireUser();
  const result = await sendPaymentLinkSms(input);
  revalidatePath(`/invoices/${input.invoiceId}`);
  return result;
}

export async function sendCustomSms(phone: string, message: string) {
  // Arbitrary free-text SMS on the shop's account — managers only.
  await requireManager();
  return sendSms({ receptor: phone, message });
}
