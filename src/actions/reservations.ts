"use server";

// Customer-facing reservation actions. The customer always comes from the
// gn_cust session (never from an argument); logged out → { ok:false, error:"UNAUTHORIZED" }.
// Expected failures are returned, never thrown (§10.1).

import { revalidatePath } from "next/cache";
import { getSettings } from "@/lib/settings";
import { rateLimit } from "@/lib/rate-limit";
import { toPersianDigits } from "@/lib/format";
import { getCurrentCustomer } from "@/lib/customer-auth";
import {
  listBookablePlatforms,
  listPlatformGames,
  getAvailability,
  quoteReservation,
  createOnlineReservation,
  cancelReservationByCustomer,
  startDepositPaymentCore,
  type AvailabilityResult,
  type BookablePlatform,
  type BookableGame,
  type BookingInput,
  type CancelOptions,
  type CancelResult,
  type ReservationQuote,
  type StartPaymentResult,
} from "@/lib/reservations";

type Fail = { ok: false; error: string };

const UNAUTHORIZED: Fail = { ok: false, error: "UNAUTHORIZED" };
const DISABLED: Fail = { ok: false, error: "رزرو آنلاین موقتاً غیرفعال است" };

function tooMany(sec: number): Fail {
  return { ok: false, error: `درخواست‌ها زیاد بود. لطفاً ${toPersianDigits(sec)} ثانیه دیگر تلاش کنید.` };
}

function revalidateCustomer() {
  revalidatePath("/account", "layout");
  revalidatePath("/reserve", "layout");
  revalidatePath("/reservations");
}

export async function getBookingCatalog(
  platformId?: string | null,
): Promise<{ ok: true; platforms: BookablePlatform[]; games: BookableGame[] } | Fail> {
  if (!(await getCurrentCustomer())) return UNAUTHORIZED;
  if (!(await getSettings()).reservationEnabled) return DISABLED;
  const platforms = await listBookablePlatforms();
  const games = platformId && platforms.some((p) => p.id === platformId) ? await listPlatformGames(platformId) : [];
  return { ok: true, platforms, games };
}

export async function getBookingAvailability(input: {
  platformId: string;
  gameId: string;
  date?: string | null;
  players?: number | null;
}): Promise<({ ok: true } & AvailabilityResult) | Fail> {
  const c = await getCurrentCustomer();
  if (!c) return UNAUTHORIZED;
  if (!(await getSettings()).reservationEnabled) return DISABLED;
  return getAvailability(input, new Date(), c.id);
}

export async function quoteBooking(input: BookingInput): Promise<{ ok: true; quote: ReservationQuote } | Fail> {
  const c = await getCurrentCustomer();
  if (!c) return UNAUTHORIZED;
  if (!(await getSettings()).reservationEnabled) return DISABLED;
  const rl = rateLimit(`resvq:${c.id}`, 120, 10 * 60_000);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  return quoteReservation(input, new Date(), c.id);
}

// next = /reserve/checkout/{id} when a deposit is due, else /account/reservations/{id}?just=confirmed.
export async function createReservation(
  input: BookingInput,
): Promise<{ ok: true; reservationId: string; code: string; next: string } | Fail> {
  const c = await getCurrentCustomer();
  if (!c) return UNAUTHORIZED;
  if (!(await getSettings()).reservationEnabled) return DISABLED;
  const rl = rateLimit(`resv:${c.id}`, 10, 10 * 60_000);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  const res = await createOnlineReservation(c, input);
  if (res.ok) revalidateCustomer();
  return res;
}

// refundMethod/refundDestination matter only when a real deposit is refunded
// (ReservationView.cancelPreview.needsRefundMethod). Default method: wallet.
export async function cancelMyReservation(id: string, opts: CancelOptions = {}): Promise<CancelResult | Fail> {
  const c = await getCurrentCustomer();
  if (!c) return UNAUTHORIZED;
  const res = await cancelReservationByCustomer(c.id, id, {
    refundMethod: opts.refundMethod === "card" ? "card" : "wallet",
    refundDestination: typeof opts.refundDestination === "string" ? opts.refundDestination : undefined,
  });
  if (res.ok) revalidateCustomer();
  return res;
}

// On success the client does `window.location.href = redirectUrl`. On a lost
// slot, `retryUrl` points back to the wizard with the same platform/game/date.
export async function startDepositPayment(reservationId: string): Promise<StartPaymentResult> {
  const c = await getCurrentCustomer();
  if (!c) return UNAUTHORIZED;
  const rl = rateLimit(`resvpay:${c.id}`, 10, 10 * 60_000);
  if (!rl.ok) return tooMany(rl.retryAfterSec);
  const res = await startDepositPaymentCore(c.id, reservationId);
  revalidateCustomer();
  return res;
}
