import {providerFetch} from "./integration"
// ─────────────────────────────────────────────────────────────
// DAYA payment gateway (diwai.ir)
// create → redirect → return/verify (+ optional signed webhook)
// Amounts are in TOMAN. The API key is a server-side secret.
// ─────────────────────────────────────────────────────────────

import { createHmac, timingSafeEqual } from "crypto";

const BASE = "https://diwai.ir";

export interface DayaCreateInput {
  key: string;
  amountToman: number;
  orderId: string; // unique per order on our side
  returnUrl: string;
  description?: string;
  mobile?: string;
  meta?: Record<string, unknown>;
}

export interface DayaCreateResult {
  ok: boolean;
  alreadyPaid?: boolean;
  paymentId?: string;
  paymentUrl?: string;
  error?: string;
}

export async function dayaCreate(input: DayaCreateInput): Promise<DayaCreateResult> {
  try {
    const res = await providerFetch(`${BASE}/api/pay/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": input.key },
      body: JSON.stringify({
        amountToman: Math.round(input.amountToman),
        orderId: input.orderId,
        returnUrl: input.returnUrl,
        description: input.description,
        mobile: input.mobile,
        meta: input.meta,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 409 || json.status === "PAID") {
      return { ok: false, alreadyPaid: true };
    }
    if (res.ok && json.ok && typeof json.paymentUrl === "string") {
      return {
        ok: true,
        paymentId: json.paymentId != null ? String(json.paymentId) : undefined,
        paymentUrl: json.paymentUrl,
      };
    }
    return {
      ok: false,
      error: (json.message as string) || (json.error as string) || `خطای درگاه (${res.status})`,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "خطای ارتباط با درگاه دایا" };
  }
}

export interface DayaVerifyResult {
  ok: boolean;
  paid: boolean;
  status?: string;
  amountToman?: number;
  refId?: string;
  paidAt?: string;
  error?: string;
}

export async function dayaVerify(input: {
  key: string;
  orderId?: string;
  paymentId?: string;
}): Promise<DayaVerifyResult> {
  try {
    const res = await providerFetch(`${BASE}/api/pay/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Api-Key": input.key },
      body: JSON.stringify(
        input.orderId ? { orderId: input.orderId } : { paymentId: input.paymentId },
      ),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      ok: Boolean(json.ok),
      paid: Boolean(json.paid),
      status: json.status as string | undefined,
      amountToman: typeof json.amountToman === "number" ? json.amountToman : undefined,
      refId: json.refId != null ? String(json.refId) : undefined,
      paidAt: json.paidAt as string | undefined,
    };
  } catch (e) {
    return { ok: false, paid: false, error: e instanceof Error ? e.message : "خطای ارتباط با درگاه دایا" };
  }
}

// HMAC-SHA256 over all fields except `sign`, sorted by key, joined k=v&k2=v2.
export function verifyDayaSign(params: Record<string, unknown>, key: string): boolean {
  const { sign, ...rest } = params as Record<string, unknown> & { sign?: unknown };
  if (typeof sign !== "string" || !sign) return false;
  const canonical = Object.keys(rest)
    .sort()
    .map((k) => `${k}=${rest[k]}`)
    .join("&");
  const expected = createHmac("sha256", key).update(canonical).digest("hex");
  try {
    const a = Buffer.from(sign);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
