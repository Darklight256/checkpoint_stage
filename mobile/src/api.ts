import { Preferences } from "@capacitor/preferences";

// Point this at your deployment. The return/SMS/gateway all live here.
export const API_BASE = ((import.meta as ImportMeta & {env:Record<string,string>}).env.VITE_API_BASE || "https://chkpnt.ir").replace(/\/$/, "");

// Thrown when the server rejects our bearer token (expired after 30 days, or
// revoked). The app treats this differently from an offline/network error: it
// forces a re-login instead of silently retrying against a dead token.
export class UnauthorizedError extends Error {
  constructor() {
    super("unauthorized");
    this.name = "UnauthorizedError";
  }
}

export async function getToken(): Promise<string | null> {
  return (await Preferences.get({ key: "token" })).value;
}

async function authHeaders(): Promise<Record<string, string>> {
  const t = await getToken();
  return t ? { Authorization: `Bearer ${t}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" };
}

// Throws UnauthorizedError on 401, a generic Error on other non-2xx.
function assertOk(res: Response) {
  if (res.status === 401) throw new UnauthorizedError();
  if (!res.ok) throw new Error(String(res.status));
}

export interface LoginResult {
  ok: boolean;
  token?: string;
  user?: { id: string; fullName: string; role: string };
  shop?: { name: string; lat: number; lng: number };
  error?: string;
}

export async function apiLogin(username: string, password: string, device: string): Promise<LoginResult> {
  try {
    const res = await fetch(`${API_BASE}/api/mobile/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, device }),
    });
    if (res.status === 429) return { ok: false, error: "rate_limited" };
    return await res.json().catch(() => ({ ok: false, error: "network" }));
  } catch {
    return { ok: false, error: "network" };
  }
}

// Best-effort: revoke the token server-side so a logged-out device can't keep
// posting. Ignores failures so offline logout still clears locally.
export async function apiLogout(): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/mobile/logout`, { method: "POST", headers: await authHeaders() });
  } catch {
    /* ignore — local clear happens regardless */
  }
}

export async function apiBootstrap(): Promise<any> {
  const res = await fetch(`${API_BASE}/api/mobile/bootstrap`, { headers: await authHeaders() });
  assertOk(res);
  return res.json();
}

export async function apiSendLocations(locations: any[]): Promise<{ ok: boolean; accepted: number }> {
  const res = await fetch(`${API_BASE}/api/mobile/locations`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ locations }),
  });
  assertOk(res);
  return res.json();
}

export async function apiSync(actions: any[]): Promise<{ ok: boolean; results: any[] }> {
  const res = await fetch(`${API_BASE}/api/mobile/sync`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ actions }),
  });
  assertOk(res);
  return res.json();
}

// Recent invoices for the "فاکتورها" screen.
export async function apiInvoices(status = "", q = ""): Promise<{ ok: boolean; invoices: any[] }> {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (q) params.set("q", q);
  const res = await fetch(`${API_BASE}/api/mobile/invoices?${params.toString()}`, { headers: await authHeaders() });
  assertOk(res);
  return res.json();
}

// Online: end a session server-side and get the authoritative invoice + players.
export async function apiEndSession(body: { sessionClientRef?: string; sessionId?: string }): Promise<any> {
  const res = await fetch(`${API_BASE}/api/mobile/session/end`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(body),
  });
  assertOk(res);
  return res.json();
}

// Online: record/charge a payment (cash | transfer | card | wallet | pos | online).
export async function apiPay(body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`${API_BASE}/api/mobile/pay`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(body),
  });
  assertOk(res);
  return res.json();
}

// Create (or find by phone) a customer.
export async function apiCreateCustomer(fullName: string, phone?: string): Promise<any> {
  const res = await fetch(`${API_BASE}/api/mobile/customer`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ fullName, phone }),
  });
  assertOk(res);
  return res.json();
}

// SMS the online payment link to a phone number.
export async function apiSendLink(body: { invoiceId: string; link: string; amount: number; phone: string }): Promise<any> {
  const res = await fetch(`${API_BASE}/api/mobile/send-link`, {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify(body),
  });
  assertOk(res);
  return res.json();
}
