// Bearer-token auth for the worker mobile app (separate from the cookie session).
import { prisma } from "./prisma";
import { randomBytes } from "crypto";

// Tokens are valid for 30 days; the app re-logs in after that.
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export async function createMobileToken(userId: string, device?: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await prisma.mobileToken.create({
    data: { token, userId, device: device ?? null, expiresAt: new Date(Date.now() + TOKEN_TTL_MS) },
  });
  return token;
}

export async function revokeMobileToken(token: string): Promise<void> {
  await prisma.mobileToken.deleteMany({ where: { token } });
}

export interface MobileUser {
  id: string;
  fullName: string;
  username: string;
  role: string;
}

// Resolve `Authorization: Bearer <token>` to an active user, or null.
export async function resolveMobileUser(req: Request): Promise<MobileUser | null> {
  const auth = req.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const token = m[1].trim();
  if(token.startsWith("web:")) return null;
  const row = await prisma.mobileToken.findUnique({
    where: { token },
    include: { user: { select: { id: true, fullName: true, username: true, role: true, active: true } } },
  });
  if (!row || !row.user.active) return null;
  if (row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return null;
  // best-effort heartbeat
  prisma.mobileToken.update({ where: { token }, data: { lastSeen: new Date() } }).catch(() => {});
  const { active: _a, ...user } = row.user;
  void _a;
  return user;
}
