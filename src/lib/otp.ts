// Customer login codes (SMS OTP). Codes and signup tickets are stored hashed;
// every state change is a conditional updateMany so parallel requests can't
// double-spend an attempt, a code or a ticket. Caps that must survive a
// restart are counted from the OtpCode rows themselves.

import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { prisma } from "./prisma";

export const OTP_TTL_MS = 120_000;
export const OTP_MAX_ATTEMPTS = 5;
export const SIGNUP_TICKET_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
const MAX_CODES_PER_DAY = 8;
const MAX_FAILED_PER_DAY = 15;

export const OTP_LOCKED_ERROR = "به دلیل تلاش‌های زیاد، ورود با این شماره تا ۲۴ ساعت آینده ممکن نیست";

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

function hashOtp(phone: string, code: string): string {
  return sha256(`otp:${phone}:${code}:${process.env.SESSION_SECRET ?? "chk-otp"}`);
}

export function hashSignupToken(token: string): string {
  return sha256(token);
}

// Persisted 24 h caps: codes issued, and failed attempts on codes never consumed.
async function isPhoneLocked(phone: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - DAY_MS);
  const failed = await prisma.otpCode.aggregate({
    where: { phone, consumedAt: null, createdAt: { gt: since } },
    _sum: { attempts: true },
  });
  return (failed._sum.attempts ?? 0) >= MAX_FAILED_PER_DAY;
}

// Creates a fresh code for `phone` and invalidates older unconsumed ones
// (expired, not deleted, so their failed attempts still count toward the cap).
export async function issueOtp(
  phone: string,
  ip: string,
): Promise<{ ok: true; id: string; code: string } | { ok: false; error: string }> {
  const now = new Date();
  if (await isPhoneLocked(phone, now)) return { ok: false, error: OTP_LOCKED_ERROR };
  const issued = await prisma.otpCode.count({
    where: { phone, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
  });
  if (issued >= MAX_CODES_PER_DAY) return { ok: false, error: OTP_LOCKED_ERROR };

  const code = String(randomInt(10000, 100000));
  await prisma.otpCode.updateMany({
    where: { phone, consumedAt: null, expiresAt: { gt: now } },
    data: { expiresAt: now },
  });
  const row = await prisma.otpCode.create({
    data: {
      phone,
      codeHash: hashOtp(phone, code),
      expiresAt: new Date(now.getTime() + OTP_TTL_MS),
      ip,
    },
  });
  return { ok: true, id: row.id, code };
}

// Removes a code whose SMS could not be sent (it never reached the user).
export async function discardOtp(id: string): Promise<void> {
  await prisma.otpCode.deleteMany({ where: { id } });
}

export async function hasLiveOtp(phone: string): Promise<boolean> {
  const n = await prisma.otpCode.count({ where: { phone, consumedAt: null, expiresAt: { gt: new Date() } } });
  return n > 0;
}

// Checks `code` against the latest live code of `phone`. An attempt is spent
// atomically BEFORE comparing; success consumes the code exactly once.
export async function verifyOtpCode(
  phone: string,
  code: string,
): Promise<{ ok: true; otpId: string } | { ok: false; error: string }> {
  const now = new Date();
  if (await isPhoneLocked(phone, now)) return { ok: false, error: OTP_LOCKED_ERROR };

  const row = await prisma.otpCode.findFirst({
    where: { phone, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!row || row.expiresAt <= now) {
    return { ok: false, error: "کد منقضی شده است. لطفاً کد جدید دریافت کنید." };
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, error: "تعداد تلاش‌ها بیش از حد مجاز بود. لطفاً کد جدید دریافت کنید." };
  }

  const spent = await prisma.otpCode.updateMany({
    where: { id: row.id, consumedAt: null, attempts: { lt: OTP_MAX_ATTEMPTS }, expiresAt: { gt: now } },
    data: { attempts: { increment: 1 } },
  });
  if (spent.count !== 1) {
    return { ok: false, error: "کد منقضی شده است. لطفاً کد جدید دریافت کنید." };
  }

  const a = Buffer.from(hashOtp(phone, code));
  const b = Buffer.from(row.codeHash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, error: "کد وارد شده صحیح نیست." };
  }

  const consumed = await prisma.otpCode.updateMany({
    where: { id: row.id, consumedAt: null },
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) {
    return { ok: false, error: "این کد قبلاً استفاده شده است. لطفاً کد جدید دریافت کنید." };
  }
  return { ok: true, otpId: row.id };
}

// One-time signup ticket for a verified phone that has no account yet.
// Returns the raw token (for the cookie); only its hash is stored.
export async function attachSignupTicket(otpId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await prisma.otpCode.update({ where: { id: otpId }, data: { signupTokenHash: hashSignupToken(token) } });
  return token;
}

// Phone behind a still-valid, unused ticket (read-only; for the onboarding page).
export async function peekSignupTicket(token: string): Promise<string | null> {
  if (!token) return null;
  const row = await prisma.otpCode.findUnique({ where: { signupTokenHash: hashSignupToken(token) } });
  if (!row || row.signupUsedAt || !row.consumedAt) return null;
  if (row.consumedAt.getTime() <= Date.now() - SIGNUP_TICKET_MS) return null;
  return row.phone;
}

// Atomically uses the ticket; returns its phone (never trust a client-sent one).
export async function consumeSignupTicket(token: string): Promise<string | null> {
  if (!token) return null;
  const now = new Date();
  const tokenHash = hashSignupToken(token);
  const used = await prisma.otpCode.updateMany({
    where: {
      signupTokenHash: tokenHash,
      signupUsedAt: null,
      consumedAt: { gt: new Date(now.getTime() - SIGNUP_TICKET_MS) },
    },
    data: { signupUsedAt: now },
  });
  if (used.count !== 1) return null;
  const row = await prisma.otpCode.findUnique({ where: { signupTokenHash: tokenHash }, select: { phone: true } });
  return row?.phone ?? null;
}
