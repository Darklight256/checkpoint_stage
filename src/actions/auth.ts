"use server";

import { prisma } from "@/lib/prisma";
import {
  hashPassword,
  setSessionCookie,
  verifyPassword,
  clearSessionCookie,
  roleHomePath,
} from "@/lib/auth";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { rateLimit, rateLimitReset } from "@/lib/rate-limit";

export async function login(formData: FormData) {
  const input = String(formData.get("username") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!input || !password) {
    return { error: "نام کاربری و رمز عبور لازم است" };
  }
  const hdrs = await headers();
  const ip = (hdrs.get("x-forwarded-for")?.split(",")[0] || hdrs.get("x-real-ip") || "unknown").trim();
  const rl = rateLimit(`login:${ip}`, 15, 5 * 60_000);
  if (!rl.ok) {
    return { error: `تلاش‌های ناموفق زیاد بود. لطفاً ${rl.retryAfterSec} ثانیه دیگر تلاش کنید.` };
  }
  // Case-insensitive username match (usernames are identifiers, not case-sensitive).
  const wanted = input.toLowerCase();
  const all = await prisma.user.findMany();
  const user = all.find((u) => u.username.toLowerCase() === wanted) ?? null;
  if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
    return { error: "نام کاربری یا رمز عبور اشتباه است" };
  }
  rateLimitReset(`login:${ip}`);
  await setSessionCookie(user.id);
  redirect(roleHomePath(user.role));
}

export async function logout() {
  await clearSessionCookie();
  redirect("/login");
}

export async function ensureSeedUser() {
  if(process.env.NODE_ENV==="production")return;
  const count = await prisma.user.count();
  if (count > 0) return;
  await prisma.user.create({
    data: {
      fullName: "مدیر",
      username: "admin",
      passwordHash: hashPassword(process.env.DEFAULT_OPERATOR_PASSWORD || "1234"),
      role: "manager",
    },
  });
}
