import {providerFetch} from "./integration"
// ─────────────────────────────────────────────────────────────
// KAVENEGAR — Iranian SMS gateway integration
// API docs: https://kavenegar.com/rest.html
// ─────────────────────────────────────────────────────────────

import { prisma } from "./prisma";
import { getSettings } from "./settings";

export interface KavenegarConfig {
  apiKey: string;
  sender?: string; // sender line, e.g. "10004346"
}

export interface KavenegarMessage {
  receptor: string;   // phone (09... or +98...)
  message: string;
  sender?: string;
}

export interface KavenegarSendResult {
  ok: boolean;
  status: number;
  messageId?: string;
  cost?: number;
  error?: string;
  raw?: unknown;
}

const BASE = "https://api.kavenegar.com/v1";

// Normalize phone to international format (+98XXXXXXXXXX) if needed.
// Kavenegar accepts 09XXXXXXXXX or 989XXXXXXXXX.
function normalizePhone(p: string): string {
  const s = p.replace(/\s|-/g, "");
  if (s.startsWith("+")) return s.slice(1);
  if (s.startsWith("00")) return s.slice(2);
  if (s.startsWith("0")) return "98" + s.slice(1);
  return s;
}

export async function sendSms(
  msg: KavenegarMessage,
  config?: KavenegarConfig,
): Promise<KavenegarSendResult> {
  const cfg = config ?? (await loadConfig());
  if (!cfg.apiKey) {
    return { ok: false, status: 0, error: "MISSING_API_KEY" };
  }

  const params = new URLSearchParams({
    receptor: normalizePhone(msg.receptor),
    message: msg.message,
  });
  const sender = msg.sender ?? cfg.sender;
  if (sender) params.set("sender", sender);

  const url = `${BASE}/${encodeURIComponent(cfg.apiKey)}/sms/send.json`;

  try {
    const res = await providerFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      // Kavenegar should respond fast; cap at 15s
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as KavenegarApiResponse;

    if (!res.ok || json.return?.status !== 200) {
      return {
        ok: false,
        status: json.return?.status ?? res.status,
        error: json.return?.message ?? `HTTP ${res.status}`,
        raw: json,
      };
    }

    const entry = Array.isArray(json.entries) ? json.entries[0] : undefined;
    return {
      ok: true,
      status: 200,
      messageId: entry?.messageid != null ? String(entry.messageid) : undefined,
      cost: entry?.cost,
      raw: json,
    };
  } catch (e) {
    return {
      ok: false,
      status: 0,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

// Login code. Uses Kavenegar's "verify/lookup" template API when the
// kavenegarOtpTemplate setting is set (faster, OTP-priority line); otherwise
// falls back to a plain sendSms with `fallbackMessage`.
export async function sendOtpSms(
  receptor: string,
  code: string,
  fallbackMessage: string,
): Promise<KavenegarSendResult> {
  const settings = await getSettings();
  const apiKey = settings.kavenegarApiKey ?? "";
  if (!apiKey) return { ok: false, status: 0, error: "MISSING_API_KEY" };
  const template = (settings.kavenegarOtpTemplate ?? "").trim();
  if (!template) {
    return sendSms(
      { receptor, message: fallbackMessage },
      { apiKey, sender: settings.kavenegarSender || undefined },
    );
  }

  const params = new URLSearchParams({ receptor: normalizePhone(receptor), token: code, template });
  const url = `${BASE}/${encodeURIComponent(apiKey)}/verify/lookup.json?${params.toString()}`;
  try {
    const res = await providerFetch(url, { signal: AbortSignal.timeout(15_000) });
    const json = (await res.json().catch(() => ({}))) as KavenegarApiResponse;
    if (!res.ok || json.return?.status !== 200) {
      return {
        ok: false,
        status: json.return?.status ?? res.status,
        error: json.return?.message ?? `HTTP ${res.status}`,
        raw: json,
      };
    }
    const entry = Array.isArray(json.entries) ? json.entries[0] : undefined;
    return {
      ok: true,
      status: 200,
      messageId: entry?.messageid != null ? String(entry.messageid) : undefined,
      cost: entry?.cost,
      raw: json,
    };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function sendInvoiceSms(invoiceId: string, message?: string): Promise<KavenegarSendResult> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: {
      session: { include: { device: { select: { name: true } } } },
      payments: { where: { status: "completed" } },
    },
  });
  if (!invoice) return { ok: false, status: 0, error: "INVOICE_NOT_FOUND" };
  if (!invoice.customerPhone) return { ok: false, status: 0, error: "NO_PHONE" };

  const settings = await getSettings();
  const text = message ?? buildInvoiceMessage({
    shopName: settings.shopName,
    invoiceCode: invoice.code,
    deviceName: invoice.session.device.name,
    totalAmount: invoice.totalAmount,
    paidAmount: invoice.paidAmount,
    depositApplied: invoice.depositApplied,
    customerName: invoice.customerName ?? "مشتری گرامی",
  });

  const result = await sendSms({
    receptor: invoice.customerPhone,
    message: text,
  });

  await logSms({
    invoiceId,
    customerPhone: invoice.customerPhone,
    message: text,
    result,
  });

  return result;
}

export async function sendPaymentLinkSms(input: {
  invoiceId: string;
  link: string;
  amount: number;
  phone?: string;
}): Promise<KavenegarSendResult> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: input.invoiceId },
    select: { customerPhone: true, code: true, customerName: true },
  });
  const phone = input.phone ?? invoice?.customerPhone;
  if (!phone) return { ok: false, status: 0, error: "NO_PHONE" };

  const settings = await getSettings();
  const message = `${settings.shopName}\nمشتری گرامی${
    invoice?.customerName ? ` ${invoice.customerName}` : ""
  }،\nلینک پرداخت فاکتور ${invoice?.code ?? ""} به مبلغ ${formatMoney(input.amount)} تومان:\n${input.link}`;

  const result = await sendSms({ receptor: phone, message });

  await logSms({
    invoiceId: input.invoiceId,
    customerPhone: phone,
    message,
    result,
  });

  return result;
}

function buildInvoiceMessage(opts: {
  shopName: string;
  invoiceCode: string;
  deviceName: string;
  totalAmount: number;
  paidAmount: number;
  depositApplied: number;
  customerName: string;
}): string {
  const remaining = Math.max(0, opts.totalAmount - opts.depositApplied - opts.paidAmount);
  let body =
    `${opts.shopName}\n` +
    `${opts.customerName} عزیز،\n` +
    `فاکتور ${opts.invoiceCode}\n` +
    `${opts.deviceName}\n` +
    `مبلغ: ${formatMoney(opts.totalAmount)} تومان`;
  if (remaining === 0) {
    body += `\nپرداخت کامل شد. ممنون از حضور شما.`;
  } else if (opts.paidAmount + opts.depositApplied > 0) {
    body += `\nبیعانه: ${formatMoney(opts.depositApplied)}\nپرداختی حضوری: ${formatMoney(opts.paidAmount)}\nباقی‌مانده: ${formatMoney(remaining)}`;
  }
  return body;
}

function formatMoney(n: number): string {
  return new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 }).format(Math.round(n));
}

async function loadConfig(): Promise<KavenegarConfig> {
  const settings = await getSettings();
  return {
    apiKey: settings.kavenegarApiKey ?? "",
    sender: settings.kavenegarSender || undefined,
  };
}

async function logSms(input: {
  invoiceId?: string;
  customerPhone: string;
  message: string;
  result: KavenegarSendResult;
}) {
  await prisma.activityLog.create({
    data: {
      action: input.result.ok ? "sms.sent" : "sms.failed",
      entityType: "Invoice",
      entityId: input.invoiceId,
      details: JSON.stringify({
        phone: input.customerPhone.slice(-4),
        messageId: input.result.messageId,
        cost: input.result.cost,
        failed: !input.result.ok,
      }),
    },
  });
}

interface KavenegarApiResponse {
  return?: { status: number; message: string };
  entries?: Array<{
    messageid: number | string;
    message?: string;
    status?: number;
    statustext?: string;
    sender?: string;
    receptor?: string;
    date?: number;
    cost?: number;
  }>;
}
