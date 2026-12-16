import {providerFetch} from "./integration"
// ─────────────────────────────────────────────────────────────
// ZIBAL payment gateway (IPG) — https://help.zibal.ir
// Flow: request → redirect to start/{trackId} → callback → verify
// Amounts are in RIAL on the wire; this app works in Toman (×10).
// ─────────────────────────────────────────────────────────────

const BASE = "https://gateway.zibal.ir";

export function zibalStartUrl(trackId: string): string {
  return `${BASE}/start/${trackId}`;
}

// Result codes for /v1/request and /v1/verify (subset we care about).
const RESULT_MESSAGES: Record<number, string> = {
  100: "موفق",
  102: "merchant یافت نشد",
  103: "merchant غیرفعال",
  104: "merchant نامعتبر",
  105: "مبلغ باید بیشتر از ۱,۰۰۰ ریال باشد",
  106: "callbackUrl نامعتبر است",
  113: "مبلغ تراکنش از سقف مجاز بیشتر است",
  201: "قبلاً تأیید شده",
  202: "سفارش پرداخت نشده یا ناموفق بوده",
  203: "trackId نامعتبر است",
};

export function zibalMessage(result: number | undefined): string {
  if (result == null) return "خطای ارتباط با درگاه";
  return RESULT_MESSAGES[result] ?? `خطای درگاه (${result})`;
}

export interface ZibalRequestInput {
  merchant: string;
  amountToman: number;
  callbackUrl: string;
  orderId?: string;
  description?: string;
  mobile?: string;
}

export interface ZibalRequestResult {
  ok: boolean;
  result?: number;
  trackId?: string;
  payUrl?: string;
  message?: string;
}

export async function zibalRequest(input: ZibalRequestInput): Promise<ZibalRequestResult> {
  try {
    if(process.env.NODE_ENV==="production"&&input.merchant==="zibal")throw new Error("درگاه نمونه مجاز نیست")
    const res = await providerFetch(`${BASE}/v1/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        merchant: input.merchant,
        amount: Math.round(input.amountToman * 10), // Toman → Rial
        callbackUrl: input.callbackUrl,
        orderId: input.orderId,
        description: input.description,
        mobile: input.mobile,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      result?: number;
      trackId?: number | string;
      message?: string;
    };
    if (json.result === 100 && json.trackId != null) {
      const trackId = String(json.trackId);
      return { ok: true, result: 100, trackId, payUrl: zibalStartUrl(trackId) };
    }
    return { ok: false, result: json.result, message: zibalMessage(json.result) };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "خطای درگاه" };
  }
}

export interface ZibalVerifyResult {
  ok: boolean;
  alreadyVerified: boolean;
  result?: number;
  status?: number;
  amountToman?: number;
  refNumber?: string;
  cardNumber?: string;
  paidAt?: string;
  message?: string;
}

export async function zibalVerify(input: {
  merchant: string;
  trackId: string;
}): Promise<ZibalVerifyResult> {
  try {
    if(process.env.NODE_ENV==="production"&&input.merchant==="zibal")throw new Error("درگاه نمونه مجاز نیست")
    const res = await providerFetch(`${BASE}/v1/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ merchant: input.merchant, trackId: input.trackId }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      result?: number;
      status?: number;
      amount?: number;
      refNumber?: number | string;
      cardNumber?: string;
      paidAt?: string;
      message?: string;
    };
    const ok = json.result === 100 || json.result === 201;
    return {
      ok,
      alreadyVerified: json.result === 201,
      result: json.result,
      status: json.status,
      amountToman: json.amount != null ? json.amount / 10 : undefined,
      refNumber: json.refNumber != null ? String(json.refNumber) : undefined,
      cardNumber: json.cardNumber,
      paidAt: json.paidAt,
      message: zibalMessage(json.result),
    };
  } catch (e) {
    return { ok: false, alreadyVerified: false, message: e instanceof Error ? e.message : "خطای درگاه" };
  }
}
