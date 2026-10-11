// Reservation time math + labels. Pure (no DB), server-local time.
// A "business day" D runs from D open to D close; when close ≤ open the window
// wraps past midnight (close is on D+1). Slots are whole hours fully inside it.
// Every label is formatted here (server) so the browser never re-interprets times.

import moment from "moment-jalaali";
import { toPersianDigits, formatToman } from "./format";
import { jalaliDayName, jalaliDayOfWeek } from "./jalali";

export const HOUR_MS = 3_600_000;

const JALALI_MONTHS = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
];

export interface ReservationHours {
  reservationOpenTime: string;  // HH:MM
  reservationCloseTime: string; // HH:MM
}

export interface BookableDate {
  date: string;      // business date "YYYY-MM-DD"
  label: string;     // "شنبه ۱۹ مهر" or "امشب — ادامه‌ی جمعه"
  isToday: boolean;
  isTonight: boolean; // previous business day whose window still contains now
}

function parseHHMM(s: string): [number, number] | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s ?? "");
  if (!m) return null;
  const h = +m[1], min = +m[2];
  return h <= 23 && min <= 59 ? [h, min] : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

// Server-local calendar date of an instant.
export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// "YYYY-MM-DD" → local midnight, or null if malformed / not a real date.
export function parseDateKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key ?? "");
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return dateKey(d) === key ? d : null;
}

export function addDays(key: string, n: number): string {
  const d = parseDateKey(key)!;
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

export function businessWindow(date: string, s: ReservationHours): { start: Date; end: Date } | null {
  const day = parseDateKey(date);
  const o = parseHHMM(s.reservationOpenTime);
  const c = parseHHMM(s.reservationCloseTime);
  if (!day || !o || !c) return null;
  const [y, mo, d] = [day.getFullYear(), day.getMonth(), day.getDate()];
  const start = new Date(y, mo, d, o[0], o[1]);
  let end = new Date(y, mo, d, c[0], c[1]);
  if (end <= start) end = new Date(y, mo, d + 1, c[0], c[1]);
  return { start, end };
}

// Hour slots [h, h+1) fully inside the business window, in order.
// Example open 10:00, close 02:00 → 10,11,…,23,00,01 (16 slots).
export function generateSlots(date: string, s: ReservationHours): Date[] {
  const w = businessWindow(date, s);
  if (!w) return [];
  let t = w.start;
  if (t.getMinutes() > 0) t = new Date(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours() + 1);
  const out: Date[] = [];
  for (; t.getTime() + HOUR_MS <= w.end.getTime(); t = new Date(t.getTime() + HOUR_MS)) out.push(t);
  return out;
}

// Slot canonicalization (§10.7): `startsAt` must be one of the business day's
// generated slots and so must every following hour. Returns the slot starts or null.
export function resolveSlotRange(
  date: string,
  startsAt: Date,
  hours: number,
  s: ReservationHours,
): Date[] | null {
  if (!Number.isInteger(hours) || hours < 1) return null;
  const valid = new Set(generateSlots(date, s).map((d) => d.getTime()));
  const out: Date[] = [];
  for (let i = 0; i < hours; i++) {
    const t = startsAt.getTime() + i * HOUR_MS;
    if (!valid.has(t)) return null;
    out.push(new Date(t));
  }
  return out;
}

// Which business day a slot start belongs to (its calendar day or the one before).
export function findBusinessDate(startsAt: Date, s: ReservationHours): string | null {
  if (isNaN(startsAt.getTime())) return null;
  const own = dateKey(startsAt);
  for (const d of [own, addDays(own, -1)]) {
    if (generateSlots(d, s).some((x) => x.getTime() === startsAt.getTime())) return d;
  }
  return null;
}

// ───── Labels ─────

function weekdayOf(date: string): string {
  return jalaliDayName(jalaliDayOfWeek(parseDateKey(date)!));
}

// "شنبه ۱۹ مهر" (+ " ۱۴۰۵" with year). Digits via toPersianDigits, not moment's
// global digit setting (JalaliDateInput flips it).
export function formatDateLabel(date: string, withYear = false): string {
  const m = moment(parseDateKey(date)!);
  const base = `${weekdayOf(date)} ${m.jDate()} ${JALALI_MONTHS[m.jMonth()]}`;
  return toPersianDigits(withYear ? `${base} ${m.jYear()}` : base);
}

// "۱۴:۰۰", or "۰۱:۰۰ بامداد" when the instant is past midnight of the business day.
export function formatClock(d: Date, businessDate: string): string {
  const clock = toPersianDigits(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
  return dateKey(d) !== businessDate ? `${clock} بامداد` : clock;
}

export function formatTimeRange(start: Date, end: Date, businessDate: string): string {
  return `${formatClock(start, businessDate)} تا ${formatClock(end, businessDate)}`;
}

// Any instant: "شنبه ۱۹ مهر ساعت ۱۹:۰۰" (calendar date, no بامداد).
export function formatInstant(d: Date): string {
  const k = dateKey(d);
  return `${formatDateLabel(k)} ساعت ${formatClock(d, k)}`;
}

// The one shared formatter for a reservation's date/time:
// "شنبه ۱۹ مهر ۱۴۰۵، ساعت ۲۲:۰۰ تا ۰۱:۰۰ بامداد" (no "·": beside Persian digits it reads as ۰).
export function formatReservationWhen(r: {
  businessDate: string | null;
  scheduledFor: Date | string;
  endsAt: Date | string | null;
  durationMinutes?: number;
}): string {
  const start = new Date(r.scheduledFor);
  const end = r.endsAt ? new Date(r.endsAt) : new Date(start.getTime() + (r.durationMinutes ?? 60) * 60_000);
  const bd = r.businessDate && parseDateKey(r.businessDate) ? r.businessDate : dateKey(start);
  return `${formatDateLabel(bd, true)}، ساعت ${formatTimeRange(start, end, bd)}`;
}

// Bookable business dates: the previous business day first while its window still
// contains `now` ("امشب"), then `reservationDaysAhead` days starting today.
export function bookableDates(
  now: Date,
  s: ReservationHours & { reservationDaysAhead: number },
): BookableDate[] {
  const today = dateKey(now);
  const out: BookableDate[] = [];
  const prev = addDays(today, -1);
  const pw = businessWindow(prev, s);
  if (pw && pw.start <= now && now < pw.end) {
    out.push({ date: prev, label: `امشب — ادامه‌ی ${weekdayOf(prev)}`, isToday: false, isTonight: true });
  }
  const days = Math.max(1, Math.round(s.reservationDaysAhead) || 1);
  for (let i = 0; i < days; i++) {
    const d = addDays(today, i);
    out.push({ date: d, label: formatDateLabel(d), isToday: i === 0, isTonight: false });
  }
  return out;
}

// ───── Money / policy (pure) ─────

// Deposit rounded to whole thousands, at least 1,000 and never above the estimate.
export function computeDeposit(estimate: number, percent: number): number {
  const p = Math.min(100, Math.max(0, percent));
  if (p <= 0 || estimate <= 0) return 0;
  return Math.min(Math.round(estimate), Math.max(1000, Math.round((estimate * p) / 100 / 1000) * 1000));
}

export function computeCancelSplit(deposit: number, penaltyPercent: number): { forfeit: number; refund: number } {
  const p = Math.min(100, Math.max(0, penaltyPercent));
  const forfeit = Math.round((deposit * p) / 100);
  return { forfeit, refund: Math.max(0, deposit - forfeit) };
}

export interface CancelPolicy {
  cancellable: boolean;     // now ≤ scheduledFor − deadline
  cancellableUntil: Date;
  untilLabel: string;
  penaltyPercent: number;
  text: string;             // sentence for the wizard summary / checkout / detail page
}

export function cancelPolicy(
  r: { scheduledFor: Date | string; cancelDeadlineHours: number; cancelPenaltyPercent: number; depositAmount: number },
  now: Date,
): CancelPolicy {
  const until = new Date(new Date(r.scheduledFor).getTime() - r.cancelDeadlineHours * HOUR_MS);
  const untilLabel = formatInstant(until);
  const p = Math.round(r.cancelPenaltyPercent);
  const cancellable = now.getTime() <= until.getTime();
  const text = !cancellable
    ? "این رزرو پس از ثبت قابل لغو نیست"
    : `قابل لغو تا ${untilLabel} ${p > 0 && r.depositAmount > 0 ? `(${toPersianDigits(p)}٪ بیعانه سوخت می‌شود)` : "(بدون جریمه)"}`;
  return { cancellable, cancellableUntil: until, untilLabel, penaltyPercent: p, text };
}

// Modal preview sentence: "۲۰٪ بیعانه (۱۲٬۰۰۰ تومان) سوخت و ۴۸٬۰۰۰ تومان عودت داده می‌شود".
export function cancelPreviewText(deposit: number, penaltyPercent: number): string {
  if (deposit <= 0) return "این رزرو بدون بیعانه است و بدون هزینه لغو می‌شود.";
  const { forfeit, refund } = computeCancelSplit(deposit, penaltyPercent);
  if (forfeit === 0) return `کل بیعانه (${formatToman(refund)}) عودت داده می‌شود.`;
  if (refund === 0) return `کل بیعانه (${formatToman(forfeit)}) سوخت می‌شود.`;
  return `${toPersianDigits(Math.round(penaltyPercent))}٪ بیعانه (${formatToman(forfeit)}) سوخت و ${formatToman(refund)} عودت داده می‌شود.`;
}
