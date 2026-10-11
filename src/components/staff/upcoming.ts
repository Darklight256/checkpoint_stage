// Server-only data for the device-card chip "رزرو ۱۵:۰۰ — <نام>" (§10.10).

import { prisma } from "@/lib/prisma";
import { HOUR_MS, dateKey, formatClock } from "@/lib/reservation-time";

export interface UpcomingReservationChip {
  time: string; // "۱۵:۰۰" / "۰۱:۰۰ بامداد"
  name: string;
}

// Earliest confirmed reservation per device starting within the next 3 hours
// (or already due and not checked in yet).
export async function upcomingReservationChips(
  now: Date = new Date(),
): Promise<Record<string, UpcomingReservationChip>> {
  const rows = await prisma.reservation.findMany({
    where: {
      status: { in: ["confirmed", "pending"] },
      scheduledFor: { lte: new Date(now.getTime() + 3 * HOUR_MS) },
      endsAt: { gt: now },
    },
    orderBy: { scheduledFor: "asc" },
    select: { deviceId: true, scheduledFor: true, businessDate: true, customerName: true, source: true },
  });
  const out: Record<string, UpcomingReservationChip> = {};
  for (const r of rows) {
    if (out[r.deviceId]) continue;
    out[r.deviceId] = {
      time: formatClock(r.scheduledFor, r.businessDate ?? dateKey(r.scheduledFor)),
      name: r.source === "block" ? "مسدود" : r.customerName || "مشتری",
    };
  }
  return out;
}
