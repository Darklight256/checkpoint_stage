// Customer (public site) auth — completely separate from staff auth
// (`gn_session`, src/lib/auth.ts). The `gn_cust` cookie holds a random token;
// the DB keeps only its sha256 hash in CustomerSession, so sessions can be
// revoked and don't depend on SESSION_SECRET.

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "crypto";
import { prisma } from "./prisma";
import type { ShopSettings } from "./settings";

const CUSTOMER_COOKIE = "gn_cust";
const SIGNUP_COOKIE = "gn_cust_signup";
const SESSION_DAYS = 30;
const SIGNUP_COOKIE_SEC = 15 * 60;
const LAST_SEEN_BUMP_MS = 60 * 60_000;

export interface CurrentCustomer {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  birthDate: Date | null;
  gender: string | null;
  walletBalance: number;
  profileCompletedAt: Date | null;
}

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

// Best-effort client IP for rate limits: x-real-ip (set by our proxy), else the
// LAST x-forwarded-for hop (the one our proxy appended), else "unknown".
export async function getClientIp(): Promise<string> {
  const h = await headers();
  const real = h.get("x-real-ip")?.trim();
  if (real) return real;
  const hops = (h.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return hops[hops.length - 1] || "unknown";
}

// Customer login works when SMS can be sent, or anywhere outside production
// (dev shows the code on screen instead).
export function customerAuthAvailable(settings: Pick<ShopSettings, "kavenegarApiKey">): boolean {
  return !!settings.kavenegarApiKey || process.env.NODE_ENV !== "production";
}

// Only same-site relative paths under /account or /reserve — prevents open redirects.
export function safeNext(next: unknown): string | null {
  if (typeof next !== "string" || next.length > 512) return null;
  if (next.includes("//") || /[\\\s\x00-\x1f]/.test(next)) return null;
  return /^\/(account|reserve)(?=$|[/?#])/.test(next) ? next : null;
}

export async function createCustomerSession(customerId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const h = await headers();
  await prisma.customerSession.create({
    data: {
      tokenHash: sha256(token),
      customerId,
      userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
      ip: await getClientIp(),
      expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60_000),
    },
  });
  const store = await cookies();
  store.set(CUSTOMER_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
}

export async function getCurrentCustomer(): Promise<CurrentCustomer | null> {
  const store = await cookies();
  const raw = store.get(CUSTOMER_COOKIE)?.value;
  if (!raw) return null;
  const session = await prisma.customerSession.findUnique({
    where: { tokenHash: sha256(raw) },
    include: {
      customer: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          birthDate: true,
          gender: true,
          walletBalance: true,
          profileCompletedAt: true,
        },
      },
    },
  });
  const now = Date.now();
  if (!session || session.revokedAt || session.expiresAt.getTime() <= now) return null;
  if (now - session.lastSeenAt.getTime() > LAST_SEEN_BUMP_MS) {
    await prisma.customerSession
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } })
      .catch(() => {});
  }
  return session.customer;
}

// For server code that must not continue without a customer. Customer-facing
// actions should instead return { ok: false, error: "UNAUTHORIZED" }.
export async function requireCustomer(): Promise<CurrentCustomer> {
  const customer = await getCurrentCustomer();
  if (!customer) throw new Error("UNAUTHORIZED");
  return customer;
}

// Page guard: pass the page's exact path + query so login returns there.
export async function requireCustomerPage(path: string): Promise<CurrentCustomer> {
  const customer = await getCurrentCustomer();
  if (!customer) redirect("/auth?next=" + encodeURIComponent(path));
  return customer;
}

// Revokes the current session row and deletes the cookie.
export async function endCustomerSession(): Promise<void> {
  const store = await cookies();
  const raw = store.get(CUSTOMER_COOKIE)?.value;
  if (raw) {
    await prisma.customerSession.updateMany({
      where: { tokenHash: sha256(raw), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  store.delete(CUSTOMER_COOKIE);
}

// ───── Signup ticket cookie (raw token; hash lives on the OtpCode row) ─────

export async function setSignupCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SIGNUP_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SIGNUP_COOKIE_SEC,
  });
}

export async function getSignupCookie(): Promise<string | null> {
  const store = await cookies();
  return store.get(SIGNUP_COOKIE)?.value ?? null;
}

export async function clearSignupCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SIGNUP_COOKIE);
}
