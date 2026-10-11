// Simple cookie-based auth — single shop, multi-user.
// For SaaS this would be replaced with NextAuth or similar.

import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { createHash, createHmac, timingSafeEqual } from "crypto";

const SESSION_COOKIE = "gn_session";
const SESSION_DAYS = 30;

// HMAC secret for signing the session cookie. Set SESSION_SECRET in the
// deploy environment; the fallback only keeps dev working.
const SESSION_SECRET = process.env.SESSION_SECRET || "chkpnt-default-session-secret-change-me";

export function hashPassword(password: string): string {
  return createHash("sha256").update(password + "::gamenet-salt").digest("hex");
}

function constantTimeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function verifyPassword(password: string, hash: string): boolean {
  return constantTimeEqual(hashPassword(password), hash);
}

// The session cookie is `userId.HMAC(userId)` so it can't be forged by setting
// it to a known/guessable user id.
function signSession(userId: string): string {
  const sig = createHmac("sha256", SESSION_SECRET).update(userId).digest("base64url");
  return `${userId}.${sig}`;
}

function verifySession(value: string): string | null {
  const idx = value.lastIndexOf(".");
  if (idx <= 0) return null;
  const userId = value.slice(0, idx);
  const sig = value.slice(idx + 1);
  const expected = createHmac("sha256", SESSION_SECRET).update(userId).digest("base64url");
  return constantTimeEqual(sig, expected) ? userId : null;
}

// Where a user lands after login, based on role.
// worker → simplified mobile panel; manager/operator → full back-office.
export function roleHomePath(role: string): string {
  return role === "worker" ? "/worker" : "/panel";
}

export async function getCurrentUser() {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const userId = verifySession(raw);
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, fullName: true, username: true, role: true, active: true },
  });
  if (!user || !user.active) return null;
  return user;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHORIZED");
  return user;
}

export async function requireManager() {
  const user = await requireUser();
  if (user.role !== "manager") throw new Error("FORBIDDEN");
  return user;
}

// Staff that operate the back-office shell (everyone except plain workers).
export async function requireStaff() {
  const user = await requireUser();
  if (user.role === "worker") throw new Error("FORBIDDEN");
  return user;
}

export async function setSessionCookie(userId: string) {
  const store = await cookies();
  store.set(SESSION_COOKIE, signSession(userId), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
