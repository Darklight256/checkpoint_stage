"use server";

// Staff reservation operations (/reservations, /worker). Expected failures are
// returned as { ok:false, error }, never thrown; every money/status change is
// logged to ActivityLog by the engine (src/lib/reservations.ts).

import { revalidatePath } from "next/cache";
import { requireStaff, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { startSession } from "@/actions/sessions";
import {
  listReservationsForStaffCore,
  getStaffAvailabilityCore,
  claimCheckIn,
  revertCheckIn,
  resolveTariff,
  markNoShowCore,
  cancelReservationByStaffCore,
  markRefundCompletedCore,
  markPaymentRefundedCore,
  createManualReservationCore,
  searchCustomersCore,
  countTodayReservations,
  type CancelResult,
  type ManualReservationInput,
  type StaffReservationFilter,
  type StaffReservationList,
  type StaffDeviceSlots,
} from "@/lib/reservations";
import type { BookableDate } from "@/lib/reservation-time";

type Fail = { ok: false; error: string };
type User = Awaited<ReturnType<typeof requireUser>>;

// "user" = operators, managers and workers; "staff" = everyone except workers.
async function guard(kind: "user" | "staff"): Promise<{ ok: true; user: User } | Fail> {
  try {
    return { ok: true, user: kind === "staff" ? await requireStaff() : await requireUser() };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message === "FORBIDDEN" ? "FORBIDDEN" : "UNAUTHORIZED" };
  }
}

function revalidateStaff() {
  revalidatePath("/reservations");
  revalidatePath("/worker");
  revalidatePath("/panel");
  revalidatePath("/account", "layout");
}

// Sidebar badge refresh: soft navigation never re-renders the (shell) layout.
export async function reservationBadgeCount(): Promise<number | null> {
  const g = await guard("staff");
  if (!g.ok) return null;
  return countTodayReservations(await getSettings());
}

export async function listReservationsForStaff(
  input: { date?: string | null; filter?: StaffReservationFilter | null } = {},
): Promise<({ ok: true } & StaffReservationList) | Fail> {
  const g = await guard("user");
  if (!g.ok) return g;
  return { ok: true, ...(await listReservationsForStaffCore(input)) };
}

export async function getStaffAvailability(date?: string | null): Promise<
  | { ok: true; date: string; dates: BookableDate[]; maxHours: number; devices: StaffDeviceSlots[]; games: { id: string; title: string }[] }
  | Fail
> {
  const g = await guard("staff");
  if (!g.ok) return g;
  return { ok: true, ...(await getStaffAvailabilityCore(date)) };
}

function sessionError(e: unknown): string {
  const code = e instanceof Error ? e.message : "";
  if (code === "DEVICE_NOT_AVAILABLE") return "دستگاه در حال استفاده است. ابتدا جلسه‌ی فعلی را ببندید.";
  if (code === "DEVICE_INACTIVE") return "دستگاه غیرفعال است";
  if (code === "NO_DEFAULT_TARIFF") return "تعرفه‌ی پیش‌فرض تعریف نشده است";
  return "شروع جلسه ناموفق بود";
}

// Check-in (+ start the device session by default). sessionId → /sessions/{id}
// (staff) or /worker/sessions/{id} (worker); null when startSession is false.
export async function checkInReservation(
  id: string,
  opts: { startSession?: boolean } = {},
): Promise<{ ok: true; sessionId: string | null } | Fail> {
  const g = await guard("user");
  if (!g.ok) return g;
  const withSession = opts.startSession !== false;
  const claimed = await claimCheckIn(g.user.id, id, { requireFreeDevice: withSession, creditToWallet: !withSession });
  if (!claimed.ok) return claimed;
  const claim = claimed.claim;
  if (!withSession) {
    revalidateStaff();
    return { ok: true, sessionId: null };
  }

  const tariff = await resolveTariff(prisma, claim.platformTariffId, await getSettings());
  let sessionId: string;
  try {
    const s = await startSession({
      reservationId: claim.id,
      deviceId: claim.deviceId,
      tariffId: tariff?.id,
      numberOfPlayers: claim.numberOfPlayers,
      customerIds: claim.customerId ? [claim.customerId] : [],
      walkInNames: claim.customerId ? [] : [claim.customerName || "مشتری رزرو"],
      notes: claim.code ? `رزرو ${claim.code}` : undefined,
    });
    sessionId = s.id;
  } catch (e) {
    await revertCheckIn(claim, g.user.id);
    return { ok: false, error: sessionError(e) };
  }
  revalidateStaff();
  return { ok: true, sessionId };
}

export async function markNoShow(id: string): Promise<{ ok: true; forfeitedAmount: number } | Fail> {
  const g = await guard("user");
  if (!g.ok) return g;
  const res = await markNoShowCore(g.user.id, id);
  if (res.ok) revalidateStaff();
  return res;
}

// Full refund of a paid deposit. refundMethod "wallet" is instant; "card" leaves
// it pending (destination optional) until markRefundCompleted.
export async function cancelReservationByStaff(
  id: string,
  opts: { reason?: string; refundMethod?: "wallet" | "card"; refundDestination?: string } = {},
): Promise<CancelResult | Fail> {
  const g = await guard("staff");
  if (!g.ok) return g;
  const res = await cancelReservationByStaffCore(g.user.id, id, {
    reason: opts.reason,
    refundMethod: opts.refundMethod === "card" ? "card" : "wallet",
    refundDestination: opts.refundDestination,
  });
  if (res.ok) revalidateStaff();
  return res;
}

export async function markRefundCompleted(id: string, reference: string): Promise<{ ok: true } | Fail> {
  const g = await guard("staff");
  if (!g.ok) return g;
  const res = await markRefundCompletedCore(g.user.id, id, reference);
  if (res.ok) revalidateStaff();
  return res;
}

export async function markPaymentRefunded(paymentId: string, reference: string): Promise<{ ok: true } | Fail> {
  const g = await guard("staff");
  if (!g.ok) return g;
  const res = await markPaymentRefundedCore(g.user.id, paymentId, reference);
  if (res.ok) revalidateStaff();
  return res;
}

export async function createManualReservation(
  input: ManualReservationInput,
): Promise<{ ok: true; reservationId: string; code: string } | Fail> {
  const g = await guard("staff");
  if (!g.ok) return g;
  const res = await createManualReservationCore(g.user.id, input);
  if (res.ok) revalidateStaff();
  return res;
}

export async function searchCustomersForBooking(
  q: string,
): Promise<{ ok: true; customers: { id: string; fullName: string; phone: string | null }[] } | Fail> {
  const g = await guard("staff");
  if (!g.ok) return g;
  return { ok: true, customers: await searchCustomersCore(q) };
}
