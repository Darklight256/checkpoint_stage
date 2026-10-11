import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMobileUser } from "@/lib/mobile-auth";
import { readJsonCapped } from "@/lib/http";

export const dynamic = "force-dynamic";

// Up to 500 small GPS pings.
const MAX_LOCATIONS_BYTES = 512 * 1024;

interface Ping {
  lat: number;
  lng: number;
  accuracy?: number;
  speed?: number;
  battery?: number;
  isMock?: boolean;
  recordedAt?: string | number;
}

// Batch upload of background-location pings collected by the worker app.
export async function POST(req: Request) {
  const user = await resolveMobileUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const parsed = await readJsonCapped<{ locations?: Ping[] }>(req, MAX_LOCATIONS_BYTES);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  const body = parsed.data;
  const list = Array.isArray(body?.locations) ? body!.locations : [];

  const data = list
    .filter((l) => l && Number.isFinite(+l.lat) && Number.isFinite(+l.lng))
    .slice(0, 500)
    .map((l) => ({
      userId: user.id,
      lat: +l.lat,
      lng: +l.lng,
      accuracy: l.accuracy != null ? +l.accuracy : null,
      speed: l.speed != null ? +l.speed : null,
      battery: l.battery != null ? Math.round(+l.battery) : null,
      isMock: Boolean(l.isMock),
      recordedAt: l.recordedAt ? new Date(l.recordedAt) : new Date(),
    }));

  if (data.length) await prisma.workerLocation.createMany({ data });
  return NextResponse.json({ ok: true, accepted: data.length });
}
