import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/auth";
import { createMobileToken } from "@/lib/mobile-auth";
import { getSettings } from "@/lib/settings";
import { readJsonCapped } from "@/lib/http";
import { rateLimit, rateLimitReset } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  return (xff ? xff.split(",")[0] : "") || req.headers.get("x-real-ip") || "unknown";
}

export async function POST(req: Request) {
  const ip = clientIp(req);
  // 10 attempts / 5 min per IP.
  const rl = rateLimit(`mlogin:${ip}`, 10, 5 * 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { ok: false, error: "too_many_attempts" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const parsed = await readJsonCapped<{ username?: string; password?: string; device?: string }>(req, 8 * 1024);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  const body = parsed.data;
  if (!body?.username || !body?.password) {
    return NextResponse.json({ ok: false, error: "missing_credentials" }, { status: 400 });
  }
  const wanted = String(body.username).trim().toLowerCase();
  // Case-insensitive match (SQLite has no insensitive mode; the staff list is tiny).
  const all = await prisma.user.findMany({
    select: { id: true, username: true, passwordHash: true, active: true, fullName: true, role: true },
  });
  const user = all.find((u) => u.username.toLowerCase() === wanted) ?? null;
  if (!user || !user.active || !verifyPassword(String(body.password), user.passwordHash)) {
    return NextResponse.json({ ok: false, error: "bad_credentials" }, { status: 401 });
  }
  rateLimitReset(`mlogin:${ip}`);
  const token = await createMobileToken(user.id, body.device);
  const s = await getSettings();
  return NextResponse.json({
    ok: true,
    token,
    user: { id: user.id, fullName: user.fullName, role: user.role },
    shop: { name: s.shopName, lat: s.shopLat, lng: s.shopLng },
  });
}
