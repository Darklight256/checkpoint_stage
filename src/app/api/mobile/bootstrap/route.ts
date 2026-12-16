import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMobileUser } from "@/lib/mobile-auth";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

// Data the app caches so it can operate offline: devices, tariffs, recent customers.
export async function GET(req: Request) {
  const user = await resolveMobileUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const [devices, tariffs, customers, settings, active, cards] = await Promise.all([
    prisma.device.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, label: true, category: true, status: true, color: true } }),
    prisma.tariff.findMany({ where: { active: true }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: {
        id: true, name: true, isDefault: true, hourlyRate: true, pricingMode: true, perPersonRates: true,
        // extra fields so the app can estimate the session total offline
        minimumCharge: true, billingUnit: true, roundingRule: true, extraPersonRate: true, categoryRates: true,
      } }),
    prisma.customer.findMany({ orderBy: { totalSessions: "desc" }, take: 200,
      select: { id: true, fullName: true, phone: true, walletBalance: true } }),
    getSettings(),
    prisma.session.findMany({ where: { status: { in: ["active", "paused"] } },
      select: { id: true, deviceId: true, startedAt: true, numberOfPlayers: true, status: true, clientRef: true } }),
    prisma.bankCard.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" },
      select: { id: true, cardNumber: true, holderName: true, bank: true } }),
  ]);

  return NextResponse.json({
    ok: true,
    v2:process.env.CHECKPOINT_V2==="1",
    serverTime: new Date().toISOString(),
    shop: { name: settings.shopName, lat: settings.shopLat, lng: settings.shopLng },
    devices,
    tariffs,
    customers: process.env.CHECKPOINT_V2 === "1" && user.role !== "manager"
      ? customers.map(({id, fullName, phone}) => ({
          id, fullName, phone: phone ? "••••" + phone.slice(-4) : null, walletBalance: null
        }))
      : customers,
    activeSessions: active,
    cards,
  });
}
