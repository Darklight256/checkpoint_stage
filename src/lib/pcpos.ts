import {providerFetch} from "./integration"
// ─────────────────────────────────────────────────────────────
// Saman Kish Central PC-POS (SepPay) card-terminal integration.
// Cloud-mediated: our server calls SepPay, which routes the sale
// to the merchant's registered terminal. The customer pays on the
// physical کارتخوان; we record the result.
//
// Protocol (github.com/arvinlp/Saman-Kish-Central-PCPOS):
//   1. OAuth2 token  POST https://idn.seppay.ir/connect/token
//   2. Get identifier POST https://cpcpos.seppay.ir/v1/PcPosTransaction/ReciveIdentifier
//   3. Start payment  POST https://cpcpos.seppay.ir/v1/PcPosTransaction/StartPayment
//
// Amounts are sent in RIAL (Toman × 10). Credentials come from the
// admin panel (issued by Saman Kish to the merchant).
// ─────────────────────────────────────────────────────────────

const TOKEN_URL = "https://idn.seppay.ir/connect/token";
const TX_BASE = "https://cpcpos.seppay.ir/v1/PcPosTransaction";

// Fixed OAuth2 client credentials for the SepCentralPcPos resource-owner flow
// (the per-merchant secret is the password sent in the form body, below).
const OAUTH_CLIENT = "ro.client";
const OAUTH_SECRET = "secret";
const SCOPE = "SepCentralPcPos openid";

export interface PcposCreds {
  username: string;
  password: string;
  terminalId: string;
}

export interface PcposSaleInput {
  creds: PcposCreds;
  amountToman: number;
  resNum: string; // our invoice / order code — shown on the receipt
}

export interface PcposSaleResult {
  ok: boolean;
  refId?: string; // RRN / trace from the terminal, used as the payment reference
  error?: string;
}

function asString(v: unknown): string | undefined {
  return v == null ? undefined : String(v);
}

async function getToken(creds: PcposCreds): Promise<{ ok: boolean; token?: string; type?: string; error?: string }> {
  try {
    const basic = Buffer.from(`${OAUTH_CLIENT}:${OAUTH_SECRET}`).toString("base64");
    const body = new URLSearchParams({
      grant_type: "password",
      username: creds.username,
      password: creds.password,
      scope: SCOPE,
    });
    const res = await providerFetch(TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basic}`,
      },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok && typeof json.access_token === "string") {
      return { ok: true, token: json.access_token, type: asString(json.token_type) ?? "Bearer" };
    }
    return {
      ok: false,
      error: asString(json.error_description) || asString(json.error) || `خطای احراز هویت کارتخوان (${res.status})`,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "خطای ارتباط با سامان‌کیش" };
  }
}

function authHeaders(token: string, type: string) {
  return { "Content-Type": "application/json", Authorization: `${type} ${token}` };
}

// Reads IsSuccess plus a best-effort message/identifier from the SepPay envelope,
// which has been seen with both PascalCase and a nested Data object.
function unwrap(json: Record<string, unknown>) {
  const data = (json.Data ?? json.data ?? {}) as Record<string, unknown>;
  const success = json.IsSuccess ?? json.isSuccess ?? data.IsSuccess;
  const message =
    asString(json.Message) || asString(json.message) || asString(json.ErrorMessage) || asString(data.Message);
  return { success: success === true, data, message };
}

async function receiveIdentifier(
  token: string,
  type: string,
  terminalId: string,
): Promise<{ ok: boolean; identifier?: string; error?: string }> {
  try {
    const res = await providerFetch(`${TX_BASE}/ReciveIdentifier`, {
      method: "POST",
      headers: authHeaders(token, type),
      body: JSON.stringify({ TerminalID: terminalId }),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const { success, data, message } = unwrap(json);
    const identifier = asString(json.Identifier) ?? asString(data.Identifier) ?? asString(json.identifier);
    if (success && identifier) return { ok: true, identifier };
    return { ok: false, error: message || `دریافت شناسه تراکنش ناموفق بود (${res.status})` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "خطای ارتباط با سامان‌کیش" };
  }
}

async function startPayment(args: {
  token: string;
  type: string;
  terminalId: string;
  amountRial: number;
  resNum: string;
  identifier: string;
}): Promise<PcposSaleResult> {
  try {
    const res = await providerFetch(`${TX_BASE}/StartPayment`, {
      method: "POST",
      headers: authHeaders(args.token, args.type),
      body: JSON.stringify({
        TerminalID: args.terminalId,
        Amount: args.amountRial,
        AccountType: 0,
        ResNum: args.resNum,
        Identifier: args.identifier,
        userNotifiable: true,
        TransactionType: 0,
      }),
      // The customer must physically tap/insert the card on the terminal, so
      // this call can block for a while — give it a generous timeout.
      signal: AbortSignal.timeout(120_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const { success, data, message } = unwrap(json);
    if (success) {
      const refId =
        asString(json.RRN) ||
        asString(json.Rrn) ||
        asString(data.RRN) ||
        asString(json.RefNum) ||
        asString(json.ReferenceNumber) ||
        asString(json.TraceNumber) ||
        args.identifier;
      return { ok: true, refId };
    }
    return { ok: false, error: message || `تراکنش کارتخوان ناموفق بود (${res.status})` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "خطای ارتباط با کارتخوان" };
  }
}

// Full sale: token → identifier → start payment on the terminal.
export async function pcposSale(input: PcposSaleInput): Promise<PcposSaleResult> {
  if (!input.creds.username || !input.creds.password || !input.creds.terminalId) {
    return { ok: false, error: "اطلاعات کارتخوان تنظیم نشده است" };
  }
  const amountRial = Math.round(input.amountToman * 10);
  if (!Number.isFinite(amountRial) || amountRial <= 0) {
    return { ok: false, error: "مبلغ نامعتبر است" };
  }

  const t = await getToken(input.creds);
  if (!t.ok || !t.token || !t.type) return { ok: false, error: t.error };

  const id = await receiveIdentifier(t.token, t.type, input.creds.terminalId);
  if (!id.ok || !id.identifier) return { ok: false, error: id.error };

  return startPayment({
    token: t.token,
    type: t.type,
    terminalId: input.creds.terminalId,
    amountRial,
    resNum: input.resNum,
    identifier: id.identifier,
  });
}
