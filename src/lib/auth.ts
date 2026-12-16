// Simple cookie-based auth — single shop, multi-user.
// For SaaS this would be replaced with NextAuth or similar.

import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "crypto";

const SESSION_COOKIE = "gn_session";
const SESSION_DAYS = 30;

function sessionHash(raw:string){return "web:"+createHash("sha256").update(raw).digest("hex")}
export function hashPassword(password:string){
 const salt=randomBytes(16).toString("hex")
 return salt+":"+scryptSync(password,salt,64).toString("hex")
}

function constantTimeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function verifyPassword(password: string, hash: string): boolean {
  if(process.env.NODE_ENV==="production" && password==="1234")return false
  const [salt,value]=hash.split(":")
  return value?constantTimeEqual(scryptSync(password,salt,64).toString("hex"),value):constantTimeEqual(createHash("sha256").update(password+"::gamenet-salt").digest("hex"),hash)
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
  const row=await prisma.mobileToken.findFirst({where:{token:sessionHash(raw),revokedAt:null,expiresAt:{gt:new Date()}}});
  const userId=row?.userId;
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
  const token=randomBytes(32).toString("hex")
  await prisma.mobileToken.create({data:{token:sessionHash(token),userId,expiresAt:new Date(Date.now()+SESSION_DAYS*86400000)}})
  store.set(SESSION_COOKIE,token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * SESSION_DAYS,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  const raw=store.get(SESSION_COOKIE)?.value
  if(raw)await prisma.mobileToken.deleteMany({where:{token:sessionHash(raw)}})
  store.delete(SESSION_COOKIE);
}
