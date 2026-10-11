"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { sendOtpSms } from "@/lib/kavenegar";
import { rateLimit } from "@/lib/rate-limit";
import { toLatinDigits, toPersianDigits } from "@/lib/format";
import { normalizeIranMobile, findCustomerByPhone } from "@/lib/phone";
import { issueOtp, discardOtp, hasLiveOtp, verifyOtpCode, attachSignupTicket, consumeSignupTicket } from "@/lib/otp";
import {
  getClientIp,
  getCurrentCustomer,
  createCustomerSession,
  endCustomerSession,
  safeNext,
  setSignupCookie,
  getSignupCookie,
  clearSignupCookie,
  customerAuthAvailable,
} from "@/lib/customer-auth";

type Fail = { ok: false; error: string };

const RESEND_SEC = 60;
const INVALID_PHONE = "شماره موبایل معتبر نیست (مثال: ۰۹۱۲۱۲۳۴۵۶۷)";

function tooMany(retryAfterSec: number): Fail {
  return { ok: false, error: `درخواست‌ها زیاد بود. لطفاً ${toPersianDigits(retryAfterSec)} ثانیه دیگر تلاش کنید.` };
}

// ───── OTP ─────

// Same answer whether or not the phone has an account (no enumeration).
export async function requestOtp(
  phoneRaw: string,
): Promise<{ ok: true; cooldownSec: number; phone: string; devCode?: string } | Fail> {
  const phone = normalizeIranMobile(String(phoneRaw ?? ""));
  if (!phone) return { ok: false, error: INVALID_PHONE };

  const settings = await getSettings();
  if (!customerAuthAvailable(settings)) {
    return { ok: false, error: "ورود مشتریان به‌زودی فعال می‌شود" };
  }

  const ip = await getClientIp();
  const ipRl = rateLimit(`otp:ip:${ip}`, 20, 60 * 60_000);
  if (!ipRl.ok) return tooMany(ipRl.retryAfterSec);
  const phoneRl = rateLimit(`otp:phone:${phone}`, 1, RESEND_SEC * 1000);
  if (!phoneRl.ok) return tooMany(phoneRl.retryAfterSec);
  // Global budget last, so requests rejected above never spend it.
  if (!rateLimit("otp:global", 200, 60 * 60_000).ok) {
    return { ok: false, error: "سرویس موقتاً در دسترس نیست. لطفاً کمی بعد تلاش کنید." };
  }

  const issued = await issueOtp(phone, ip);
  if (!issued.ok) return issued;

  // DEV ONLY: no SMS key outside production → show the code on screen.
  if (process.env.NODE_ENV !== "production" && !settings.kavenegarApiKey) {
    console.info(`[otp] DEV code for ${phone}: ${issued.code}`);
    return { ok: true, cooldownSec: RESEND_SEC, phone, devCode: issued.code };
  }

  const sms = await sendOtpSms(
    phone,
    issued.code,
    `${settings.shopName}\nکد ورود شما: ${issued.code}\nاین کد تا ۲ دقیقه معتبر است.`,
  );
  if (!sms.ok) {
    await discardOtp(issued.id);
    return { ok: false, error: "ارسال پیامک ناموفق بود. لطفاً چند دقیقه دیگر دوباره تلاش کنید." };
  }
  return { ok: true, cooldownSec: RESEND_SEC, phone };
}

// Redirects on success (to `next`/account, or onboarding for a new phone);
// returns { ok: false, error } otherwise.
export async function verifyOtp(phoneRaw: string, code: string, next?: string): Promise<Fail> {
  const phone = normalizeIranMobile(String(phoneRaw ?? ""));
  if (!phone) return { ok: false, error: INVALID_PHONE };
  const cleanCode = toLatinDigits(String(code ?? "")).replace(/\s/g, "");
  if (!/^\d{5}$/.test(cleanCode)) return { ok: false, error: "کد تأیید ۵ رقمی است." };

  const ip = await getClientIp();
  const ipRl = rateLimit(`otpv:ip:${ip}`, 30, 10 * 60_000);
  if (!ipRl.ok) return tooMany(ipRl.retryAfterSec);
  // Count per-phone only when a live code exists, so strangers can't lock a phone
  // that has no code (without a code, verifyOtpCode spends nothing anyway).
  if (await hasLiveOtp(phone)) {
    const phoneRl = rateLimit(`otpv:phone:${phone}`, 10, 10 * 60_000);
    if (!phoneRl.ok) return tooMany(phoneRl.retryAfterSec);
  }

  const result = await verifyOtpCode(phone, cleanCode);
  if (!result.ok) return result;

  const safe = safeNext(next);
  const customer = await findCustomerByPhone(phone);
  let target: string;
  if (customer) {
    await createCustomerSession(customer.id);
    await prisma.customer.update({ where: { id: customer.id }, data: { lastLoginAt: new Date() } });
    target = safe ?? "/account";
  } else {
    const token = await attachSignupTicket(result.otpId);
    await setSignupCookie(token);
    target = "/auth/onboarding" + (safe ? "?next=" + encodeURIComponent(safe) : "");
  }
  redirect(target);
}

// ───── Profile validation (signup + profile edit) ─────

const profileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "نام و نام خانوادگی حداقل ۲ حرف است")
    .max(60, "نام و نام خانوادگی حداکثر ۶۰ حرف است"),
  birthDate: z
    .string()
    .trim()
    .refine((s) => s === "" || /^\d{4}-\d{2}-\d{2}$/.test(s), "تاریخ تولد معتبر نیست"),
  gender: z.enum(["male", "female", ""], { message: "جنسیت معتبر نیست" }),
  email: z
    .string()
    .trim()
    .max(120, "ایمیل معتبر نیست")
    .refine((s) => s === "" || z.string().email().safeParse(s).success, "ایمیل معتبر نیست"),
});

type ProfileData = { fullName: string; birthDate: Date | null; gender: string | null; email: string | null };

function parseProfile(formData: FormData): { ok: true; data: ProfileData } | Fail {
  const parsed = profileSchema.safeParse({
    fullName: String(formData.get("fullName") ?? ""),
    birthDate: toLatinDigits(String(formData.get("birthDate") ?? "")),
    gender: String(formData.get("gender") ?? ""),
    email: String(formData.get("email") ?? ""),
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "اطلاعات نامعتبر است" };
  const { fullName, birthDate, gender, email } = parsed.data;

  let birth: Date | null = null;
  if (birthDate) {
    const [y, m, d] = birthDate.split("-").map(Number);
    // Noon local time so the calendar day never shifts across time zones.
    birth = new Date(y, m - 1, d, 12);
    const valid = birth.getFullYear() === y && birth.getMonth() === m - 1 && birth.getDate() === d;
    if (!valid || y < 1900 || birth.getTime() > Date.now()) {
      return { ok: false, error: "تاریخ تولد معتبر نیست" };
    }
  }
  return {
    ok: true,
    data: { fullName, birthDate: birth, gender: gender || null, email: email ? email.toLowerCase() : null },
  };
}

// ───── Signup (onboarding) ─────

// Redirects on success; returns { ok: false, error } otherwise.
export async function completeSignup(formData: FormData): Promise<Fail> {
  const token = await getSignupCookie();
  if (!token) return { ok: false, error: "مهلت ثبت‌نام تمام شده است. لطفاً دوباره وارد شوید." };
  const parsed = parseProfile(formData);
  if (!parsed.ok) return parsed;
  const data = parsed.data;

  const phone = await consumeSignupTicket(token);
  if (!phone) return { ok: false, error: "مهلت ثبت‌نام تمام شده است. لطفاً دوباره وارد شوید." };

  const now = new Date();
  // A row may exist by now (staff created it, or a parallel signup) → reuse it,
  // filling only empty fields.
  let customer = await findCustomerByPhone(phone);
  if (!customer) {
    try {
      customer = await prisma.customer.create({
        data: { ...data, phone, profileCompletedAt: now, lastLoginAt: now },
      });
    } catch {
      customer = await findCustomerByPhone(phone);
      if (!customer) return { ok: false, error: "ثبت‌نام انجام نشد. لطفاً دوباره تلاش کنید." };
    }
  }
  await prisma.customer.update({
    where: { id: customer.id },
    data: {
      fullName: customer.fullName.trim() ? undefined : data.fullName,
      email: customer.email ?? data.email,
      birthDate: customer.birthDate ?? data.birthDate,
      gender: customer.gender ?? data.gender,
      profileCompletedAt: customer.profileCompletedAt ?? now,
      lastLoginAt: now,
    },
  });

  await createCustomerSession(customer.id);
  await clearSignupCookie();
  redirect(safeNext(formData.get("next")) ?? "/account");
}

// ───── Session & profile ─────

export async function customerLogout() {
  await endCustomerSession();
  redirect("/");
}

export async function updateCustomerProfile(formData: FormData): Promise<{ ok: true } | Fail> {
  const customer = await getCurrentCustomer();
  if (!customer) return { ok: false, error: "UNAUTHORIZED" };
  const parsed = parseProfile(formData);
  if (!parsed.ok) return parsed;
  await prisma.customer.update({
    where: { id: customer.id },
    data: { ...parsed.data, profileCompletedAt: customer.profileCompletedAt ?? new Date() },
  });
  revalidatePath("/account", "layout");
  return { ok: true };
}
