import {enabled,wallet} from "./v2/core"
import {randomUUID} from "node:crypto"
// Reservation engine. Server only — imported by actions, route handlers and
// pages; it is NOT a "use server" module, so nothing here is callable from the
// browser directly.
//
// Rules (SPEC §10.1): every helper that may run inside a transaction takes an
// explicit `db`; inside $transaction only `tx` is used (a write through the
// global client deadlocks SQLite). Settings / gateway I/O happen before the
// transaction. P2002 is never caught inside a transaction callback. Every state
// transition is a conditional updateMany that acts only when count === 1.

import { Prisma, type PrismaClient, type Tariff } from "@prisma/client";
import { randomBytes, randomInt } from "crypto";
import { z } from "zod";
import { prisma } from "./prisma";
import { getSettings, type ShopSettings } from "./settings";
import { calculatePrice, type BreakdownItem, type PricingMode, type TimeRule } from "./pricing";
import { toLatinDigits, toPersianDigits } from "./format";
import { normalizeIranMobile, findCustomerByPhone } from "./phone";
import { GATEWAY_NOT_CONFIGURED, getReservationGateway } from "./reservation-gateway";
import {
  HOUR_MS,
  bookableDates,
  businessWindow,
  cancelPolicy,
  cancelPreviewText,
  computeCancelSplit,
  computeDeposit,
  findBusinessDate,
  formatClock,
  formatDateLabel,
  formatInstant,
  formatReservationWhen,
  formatTimeRange,
  generateSlots,
  parseDateKey,
  resolveSlotRange,
  type BookableDate,
} from "./reservation-time";
import {
  depositStatusLabel,
  paymentStatusLabel,
  refundMethodLabel,
  refundStatusLabel,
  reservationStatusLabel,
} from "./reservation-labels";

export type Db = Prisma.TransactionClient | PrismaClient;
export type Fail = { ok: false; error: string };

export const SLOT_TAKEN = "این ساعت همین حالا توسط شخص دیگری رزرو شد. لطفاً زمان دیگری انتخاب کنید.";
export const SLOT_GONE = "متأسفانه این زمان دیگر آزاد نیست؛ لطفاً زمان دیگری انتخاب کنید";
const STALE = "وضعیت رزرو تغییر کرده است. لطفاً صفحه را دوباره بارگذاری کنید.";
const NOT_FOUND = "رزرو پیدا نشد";
const LATE_SLOT_REASON = "زمان رزرو پیش از تکمیل پرداخت توسط شخص دیگری گرفته شد";
const LATE_TIME_REASON = "زمان رزرو پیش از تکمیل پرداخت فرا رسید";
const LIMIT_REASON = "سقف ۴ رزرو فعال پیش از تکمیل پرداخت پر شد";
const MAX_UPCOMING = 4;
const TOO_MANY_UPCOMING = "حداکثر ۴ رزرو فعال می‌توانید داشته باشید";

// Confirmed upcoming bookings of a customer (the 4-active limit), excluding `exceptId`.
const countUpcoming = (db: Db, customerId: string, now: Date, exceptId?: string) =>
  db.reservation.count({
    where: {
      customerId,
      status: { in: ["confirmed", "pending"] },
      endsAt: { gt: now },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  });
const TEST_NOTE = "آزمایشی";
const RUNNING_SESSION_MS = 2 * HOUR_MS;
const MIN_PAY_HOLD_MS = 15 * 60_000;
const MAX_HOLDS = 3;

const fail = (error: string): Fail => ({ ok: false, error });

// Thrown inside a transaction to roll it back with a user-facing message.
class Abort extends Error {}

function inTx<T>(db: Db, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return "$transaction" in db ? db.$transaction(fn) : fn(db);
}

async function runTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T | Fail> {
  try {
    return await prisma.$transaction(fn);
  } catch (e) {
    if (e instanceof Abort) return fail(e.message);
    throw e;
  }
}

// P2002 target ("deviceId,startsAt" / "code"), or null for any other error.
function uniqueTarget(e: unknown): string | null {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return null;
  const t = (e.meta as { target?: unknown } | undefined)?.target;
  return Array.isArray(t) ? t.join(",") : String(t ?? "");
}
const isSlotTarget = (t: string) => /startsAt|ReservationSlot/.test(t);

export async function logActivity(
  db: Db,
  a: { userId?: string | null; action: string; entityId: string; details?: unknown },
): Promise<void> {
  await db.activityLog.create({
    data: {
      userId: a.userId ?? null,
      action: a.action,
      entityType: "Reservation",
      entityId: a.entityId,
      details: a.details === undefined ? null : JSON.stringify(a.details),
    },
  });
}

const slotStartsOf = (r: { scheduledFor: Date; durationMinutes: number }): Date[] =>
  Array.from({ length: Math.max(1, Math.round(r.durationMinutes / 60)) }, (_, i) =>
    new Date(r.scheduledFor.getTime() + i * HOUR_MS),
  );

const endOf = (r: { scheduledFor: Date; endsAt: Date | null; durationMinutes: number }): Date =>
  r.endsAt ?? new Date(r.scheduledFor.getTime() + r.durationMinutes * 60_000);

// ───────────────────────── Lazy status sync ─────────────────────────

// Idempotent and cheap: indexed candidate reads, then one conditional update per row.
// Works standalone (own short transaction) or inside the caller's tx.
export async function syncReservationStatuses(db: Db = prisma, now: Date = new Date()): Promise<void> {
  const holds = await db.reservation.findMany({
    where: { status: "pending_payment", holdExpiresAt: { lt: now } },
    select: { id: true },
  });
  const overdue = await db.reservation.findMany({
    where: { status: { in: ["confirmed", "pending"] }, endsAt: { lt: now } },
    select: { id: true, status: true, source: true, depositStatus: true, depositAmount: true },
  });
  const finished = await db.reservation.findMany({
    where: { status: "started", endsAt: { lt: now } },
    select: { id: true },
  });
  if (!holds.length && !overdue.length && !finished.length) return;

  await inTx(db, async (tx) => {
    for (const r of holds) {
      const c = await tx.reservation.updateMany({
        where: { id: r.id, status: "pending_payment", holdExpiresAt: { lt: now } },
        data: { status: "expired", depositStatus: "none" },
      });
      if (c.count === 1) await tx.reservationSlot.deleteMany({ where: { reservationId: r.id } });
    }
    for (const r of overdue) {
      const paid = r.depositStatus === "paid" && r.depositAmount > 0;
      const c = await tx.reservation.updateMany({
        where: { id: r.id, status: r.status, depositStatus: r.depositStatus },
        // A staff block just ends; a booking nobody checked in is a no-show.
        data:
          r.source === "block"
            ? { status: "completed" }
            : { status: "no_show", ...(paid ? { depositStatus: "forfeited", forfeitedAmount: r.depositAmount } : {}) },
      });
      if (c.count === 1) await tx.reservationSlot.deleteMany({ where: { reservationId: r.id } });
    }
    for (const r of finished) {
      await tx.reservation.updateMany({ where: { id: r.id, status: "started" }, data: { status: "completed" } });
    }
  });
}

// ───────────────────────── Catalog ─────────────────────────

const ELIGIBLE_DEVICE = {
  active: true,
  reservable: true,
  status: { not: "out_of_service" },
} satisfies Prisma.DeviceWhereInput;

// platform.tariffId (if active) → settings.defaultTariffId (if active) → isDefault active → first active.
export async function resolveTariff(
  db: Db,
  platformTariffId: string | null | undefined,
  settings: Pick<ShopSettings, "defaultTariffId">,
): Promise<Tariff | null> {
  for (const id of [platformTariffId, settings.defaultTariffId]) {
    if (!id) continue;
    const t = await db.tariff.findFirst({ where: { id, active: true } });
    if (t) return t;
  }
  return (
    (await db.tariff.findFirst({ where: { isDefault: true, active: true }, orderBy: { createdAt: "asc" } })) ??
    (await db.tariff.findFirst({ where: { active: true }, orderBy: { createdAt: "asc" } }))
  );
}

export interface BookablePlatform {
  id: string;
  name: string;
  shortName: string;
  icon: string | null;
  color: string;
  deviceCount: number;
  gameCount: number;
}

// Active platforms with ≥1 eligible device (active, reservable, not out of service, ≥1 active game).
export async function listBookablePlatforms(db: Db = prisma): Promise<BookablePlatform[]> {
  const rows = await db.platform.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: {
      devices: {
        where: { ...ELIGIBLE_DEVICE, games: { some: { game: { active: true } } } },
        select: { games: { where: { game: { active: true } }, select: { gameId: true } } },
      },
    },
  });
  return rows
    .filter((p) => p.devices.length > 0)
    .map((p) => ({
      id: p.id,
      name: p.name,
      shortName: p.shortName,
      icon: p.icon,
      color: p.color,
      deviceCount: p.devices.length,
      gameCount: new Set(p.devices.flatMap((d) => d.games.map((g) => g.gameId))).size,
    }));
}

export interface BookableGame {
  id: string;
  title: string;
  genre: string | null;
  description: string | null;
  coverImage: string | null;
  maxPlayers: number | null;
  deviceCount: number;
  playersCap: number; // max players bookable for this game on this platform
}

export async function listPlatformGames(platformId: string, db: Db = prisma): Promise<BookableGame[]> {
  const deviceWhere = { ...ELIGIBLE_DEVICE, platformId, platform: { active: true } };
  const games = await db.game.findMany({
    where: { active: true, devices: { some: { device: deviceWhere } } },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
    include: { devices: { where: { device: deviceWhere }, select: { device: { select: { maxPlayers: true } } } } },
  });
  return games.map((g) => ({
    id: g.id,
    title: g.title,
    genre: g.genre,
    description: g.description,
    coverImage: g.coverImage,
    maxPlayers: g.maxPlayers,
    deviceCount: g.devices.length,
    // Largest device decides the cap; smaller devices are filtered out per player count.
    playersCap: Math.max(1, Math.min(g.maxPlayers ?? Infinity, Math.max(...g.devices.map((d) => d.device.maxPlayers)))),
  }));
}

// Staff sidebar badge: today's (and tonight's) confirmed reservations that haven't ended yet.
export async function countTodayReservations(s: ShopSettings, now: Date = new Date()): Promise<number> {
  const today = bookableDates(now, s)
    .filter((d) => d.isToday || d.isTonight)
    .map((d) => d.date);
  return prisma.reservation.count({
    where: {
      businessDate: { in: today },
      status: { in: ["confirmed", "pending"] },
      source: { not: "block" },
      endsAt: { gt: now },
    },
  });
}

// ───────────────────────── Availability ─────────────────────────

export interface SlotView {
  startsAt: string; // ISO; send back as-is to quote/create
  label: string;    // "۱۴:۰۰" / "۰۱:۰۰ بامداد"
  available: boolean;
  reason?: string;
  ownHold?: boolean; // the viewer's own unpaid hold → selectable ("نگه‌داشته برای شما")
}

export interface DeviceAvailability {
  id: string;
  name: string;
  label: string;
  color: string;
  category: string;
  maxPlayers: number;
  freeCount: number;
  slots: SlotView[];
}

interface Busy {
  booked: Set<string>;  // deviceId|ms
  ownHeld: Set<string>; // deviceId|ms held by the viewer's own pending_payment hold
  inUse: Set<string>;   // deviceIds with an active/paused session
}

async function loadBusy(db: Db, deviceIds: string[], dates: string[], s: ShopSettings, customerId?: string): Promise<Busy> {
  const first = businessWindow(dates[0], s);
  const last = businessWindow(dates[dates.length - 1], s);
  if (!deviceIds.length || !first || !last) return { booked: new Set(), ownHeld: new Set(), inUse: new Set() };
  const rows = await db.reservationSlot.findMany({
    where: { deviceId: { in: deviceIds }, startsAt: { gte: first.start, lt: last.end } },
    select: { deviceId: true, startsAt: true, reservation: { select: { customerId: true, status: true } } },
  });
  // Mirrors prepareBooking's ownHoldsOf: re-selecting your own hold replaces it.
  const own = (r: (typeof rows)[number]) =>
    !!customerId && r.reservation.customerId === customerId && r.reservation.status === "pending_payment";
  const sessions = await db.session.findMany({
    where: { deviceId: { in: deviceIds }, status: { in: ["active", "paused"] } },
    select: { deviceId: true },
  });
  const key = (r: (typeof rows)[number]) => `${r.deviceId}|${r.startsAt.getTime()}`;
  const booked=new Set(rows.filter((r) => !own(r)).map(key))
  if(enabled()){
    const blocks=await db.document.findMany({where:{kind:{in:["holiday","outage"]},at:{lt:last.end},until:{gt:first.start}}})
    for(const device of deviceIds)for(const date of dates)for(const slot of generateSlots(date,s))
      if(blocks.some(b=>(b.kind==="holiday"||device===b.owner)&&+slot<+b.until!&&+slot+HOUR_MS>+b.at))booked.add(device+"|"+slot.getTime())
  }
  return {
    booked,
    ownHeld: new Set(rows.filter(own).map(key)),
    inUse: new Set(sessions.map((x) => x.deviceId)),
  };
}

function slotViews(deviceId: string, date: string, s: ShopSettings, busy: Busy, now: Date, leadMinutes: number): SlotView[] {
  const earliest = now.getTime() + leadMinutes * 60_000;
  const runningUntil = now.getTime() + RUNNING_SESSION_MS;
  return generateSlots(date, s).map((t) => {
    const ms = t.getTime();
    let reason: string | undefined;
    if (ms < earliest) reason = "زمان گذشته";
    else if (busy.booked.has(`${deviceId}|${ms}`)) reason = "رزرو شده";
    else if (busy.inUse.has(deviceId) && ms < runningUntil) reason = "در حال استفاده";
    const ownHold = !reason && busy.ownHeld.has(`${deviceId}|${ms}`);
    return {
      startsAt: t.toISOString(),
      label: formatClock(t, date),
      available: !reason,
      ...(reason ? { reason } : {}),
      ...(ownHold ? { ownHold } : {}),
    };
  });
}

export interface AvailabilityResult {
  date: string;          // the business date shown
  dates: BookableDate[];
  freeDates: string[];   // bookable dates with ≥1 free slot for this game/players
  fullDates: string[];   // no free slot because hours are taken ("تکمیل"), not just past
  players: number;       // clamped to 1..playersCap
  playersCap: number;
  maxHours: number;
  devices: DeviceAvailability[]; // devices with freeCount 0 → "سیستم‌های پر"
}

// Devices of the platform that have the game, with their hour slots for `date`
// (default: the first bookable date with a free slot). `customerId` = the viewer,
// whose own unpaid holds stay selectable.
async function memberHours(customerId:string|undefined,now:Date){
 const settings=await getSettings()
 if(!enabled()||!customerId||!await prisma.document.findUnique({where:{id:"member:"+customerId}}))return settings
 const {summary}=await import("./v2/club")
 const {perks}=await summary(prisma,customerId,now)
 return {...settings,reservationDaysAhead:settings.reservationDaysAhead+perks.advanceDays}
}
export async function getAvailability(
  input: { platformId: string; gameId: string; date?: string | null; players?: number | null },
  now: Date = new Date(),
  customerId?: string,
): Promise<({ ok: true } & AvailabilityResult) | Fail> {
  const s = await memberHours(customerId,now);
  await syncReservationStatuses(prisma, now);
  const game = await prisma.game.findFirst({ where: { id: String(input.gameId ?? ""), active: true } });
  if (!game) return fail("بازی انتخاب‌شده در دسترس نیست");
  const all = await prisma.device.findMany({
    where: {
      ...ELIGIBLE_DEVICE,
      platformId: String(input.platformId ?? ""),
      platform: { active: true },
      games: { some: { gameId: game.id } },
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  if (!all.length) return fail("برای این بازی سیستم قابل رزروی وجود ندارد");

  const playersCap = Math.max(1, Math.min(game.maxPlayers ?? Infinity, Math.max(...all.map((d) => d.maxPlayers))));
  const players = Math.min(playersCap, Math.max(1, Math.floor(Number(input.players) || 1)));
  const devices = all.filter((d) => d.maxPlayers >= players);
  const dates = bookableDates(now, s);
  const busy = await loadBusy(prisma, devices.map((d) => d.id), dates.map((d) => d.date), s, customerId);

  const byDate = new Map(
    dates.map((d) => [
      d.date,
      devices.map((dev) => {
        const slots = slotViews(dev.id, d.date, s, busy, now, s.reservationMinLeadMinutes);
        return {
          id: dev.id,
          name: dev.name,
          label: dev.label,
          color: dev.color,
          category: dev.category,
          maxPlayers: dev.maxPlayers,
          freeCount: slots.filter((x) => x.available).length,
          slots,
        };
      }),
    ]),
  );
  const freeDates = dates.filter((d) => byDate.get(d.date)!.some((x) => x.freeCount > 0)).map((d) => d.date);
  const fullDates = dates
    .filter((d) => !freeDates.includes(d.date))
    .filter((d) => byDate.get(d.date)!.some((x) => x.slots.some((sl) => sl.reason && sl.reason !== "زمان گذشته")))
    .map((d) => d.date);
  const date =
    input.date && byDate.has(input.date) ? input.date : (freeDates[0] ?? dates[0].date);
  return {
    ok: true,
    date,
    dates,
    freeDates,
    fullDates,
    players,
    playersCap,
    maxHours: s.reservationMaxHours,
    devices: byDate.get(date)!,
  };
}

// ───────────────────────── Booking validation + quote ─────────────────────────

const bookingSchema = z.object({
  deviceId: z.string().min(1).max(64),
  gameId: z.string().min(1).max(64).nullish(),
  startsAt: z.string().min(1).max(40),
  hours: z.number().int().min(1).max(24),
  players: z.number().int().min(1).max(12),
});

export type BookingInput = z.input<typeof bookingSchema>;

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  try {
    return JSON.parse(s || "") as T;
  } catch {
    return fallback;
  }
}

interface PreparedBooking {
  device: Prisma.DeviceGetPayload<{ include: { platform: true } }>;
  game: { id: string; title: string } | null;
  businessDate: string;
  start: Date;
  end: Date;
  slots: Date[];
  hours: number;
  players: number;
  tariff: Tariff | null;
  estimatedAmount: number;
  breakdown: BreakdownItem[];
  depositPercent: number;
  depositAmount: number;
}

// Shared by quote, online create and staff manual booking. Recomputes everything
// server-side; nothing client-sent beyond ids/time/hours/players is trusted.
async function prepareBooking(
  db: Db,
  raw: unknown,
  s: ShopSettings,
  now: Date,
  mode: "online" | "staff",
  opts: { ownHoldsOf?: string; needPrice?: boolean } = {},
): Promise<{ ok: true; b: PreparedBooking } | Fail> {
  const parsed = bookingSchema.safeParse(raw);
  if (!parsed.success) return fail("اطلاعات رزرو نامعتبر است");
  const { deviceId, gameId, hours, players } = parsed.data;
  const online = mode === "online";

  if (online && hours > s.reservationMaxHours) {
    return fail(`حداکثر ${toPersianDigits(s.reservationMaxHours)} ساعت در هر رزرو قابل انتخاب است`);
  }
  const start = new Date(parsed.data.startsAt);
  const businessDate = findBusinessDate(start, s);
  if (!businessDate || !bookableDates(now, s).some((d) => d.date === businessDate)) {
    return fail("زمان انتخابی قابل رزرو نیست");
  }
  const slots = resolveSlotRange(businessDate, start, hours, s);
  if (!slots) return fail("ساعت‌های انتخابی باید پشت‌سرهم و در یک روز کاری باشند");
  const lead = online ? s.reservationMinLeadMinutes : 0;
  if (start.getTime() < now.getTime() + lead * 60_000) return fail("این ساعت دیگر قابل رزرو نیست");

  const device = await db.device.findUnique({ where: { id: deviceId }, include: { platform: true } });
  if (!device || !device.active || device.status === "out_of_service") return fail("سیستم انتخاب‌شده در دسترس نیست");
  if (online && (!device.reservable || !device.platform?.active)) return fail("سیستم انتخاب‌شده قابل رزرو آنلاین نیست");
  if (online && players > device.maxPlayers) return fail("تعداد نفرات برای این سیستم مجاز نیست");

  let game: PreparedBooking["game"] = null;
  if (gameId) {
    const g = await db.game.findFirst({
      where: { id: gameId, ...(online ? { active: true, devices: { some: { deviceId } } } : {}) },
    });
    if (!g) return fail("این بازی روی سیستم انتخاب‌شده در دسترس نیست");
    if (online && g.maxPlayers != null && players > g.maxPlayers) return fail("تعداد نفرات برای این بازی مجاز نیست");
    game = { id: g.id, title: g.title };
  } else if (online) {
    return fail("لطفاً بازی را انتخاب کنید");
  }

  // Friendly early check; the unique constraint is the real guard. The
  // customer's own pending holds don't count — creating a new one cancels them.
  if(enabled()&&await db.document.count({where:{OR:[{kind:"holiday"},{kind:"outage",owner:deviceId}],at:{lt:new Date(+start+hours*HOUR_MS)},until:{gt:start}}}))return fail("در این بازه دستگاه یا مجموعه تعطیل است")
  const taken = await db.reservationSlot.count({
    where: {
      deviceId,
      startsAt: { in: slots },
      ...(opts.ownHoldsOf
        ? { NOT: { reservation: { customerId: opts.ownHoldsOf, status: "pending_payment" } } }
        : {}),
    },
  });
  if (taken > 0) return fail("بخشی از این بازه قبلاً رزرو شده است. لطفاً زمان دیگری انتخاب کنید.");

  const end = new Date(start.getTime() + hours * HOUR_MS);
  let tariff: Tariff | null = null;
  let estimatedAmount = 0;
  let breakdown: BreakdownItem[] = [];
  if (opts.needPrice !== false) {
    tariff = await resolveTariff(db, device.platform?.tariffId, s);
    if (!tariff && online) return fail("تعرفه‌ای برای محاسبه هزینه تعریف نشده");
    if (tariff) {
      const pricing = calculatePrice({
        startedAt: start,
        endedAt: end,
        numberOfPlayers: players,
        deviceCategory: device.category,
        hourlyRate: tariff.hourlyRate,
        minimumCharge: tariff.minimumCharge,
        billingUnit: tariff.billingUnit,
        roundingRule: tariff.roundingRule as "up" | "down" | "nearest",
        extraPersonRate: tariff.extraPersonRate,
        pricingMode: tariff.pricingMode as PricingMode,
        perPersonRates: parseJson<number[]>(tariff.perPersonRates, []),
        timeRules: parseJson<TimeRule[]>(tariff.timeRules, []),
        categoryRates: parseJson<Record<string, number>>(tariff.categoryRates, {}),
      });
      estimatedAmount = Math.round(pricing.total);
      breakdown = pricing.breakdown;
    }
  }
  const depositPercent = online
    ? Math.min(100, Math.max(0, device.depositPercent ?? s.reservationDepositPercent))
    : 0;
  const depositAmount = computeDeposit(estimatedAmount, depositPercent);
  // No usable gateway → refuse before any hold blocks the hours (deposit 0 still books).
  if (depositAmount > 0 && "error" in getReservationGateway(s.reservationPaymentProvider)) {
    return fail(`${GATEWAY_NOT_CONFIGURED}؛ لطفاً با مجموعه تماس بگیرید`);
  }
  return {
    ok: true,
    b: {
      device,
      game,
      businessDate,
      start,
      end,
      slots,
      hours,
      players,
      tariff,
      estimatedAmount,
      breakdown,
      depositPercent,
      depositAmount,
    },
  };
}

export interface ReservationQuote {
  deviceId: string;
  deviceName: string;
  gameId: string | null;
  gameTitle: string | null;
  businessDate: string;
  startsAt: string;
  endsAt: string;
  hours: number;
  players: number;
  whenLabel: string;
  estimatedAmount: number;
  depositPercent: number;
  depositAmount: number;
  payAtVenue: number;
  breakdown: BreakdownItem[];
  tariffName: string | null;
  policyText: string; // "قابل لغو تا … (بدون جریمه)" / "این رزرو پس از ثبت قابل لغو نیست"
}

function toQuote(b: PreparedBooking, s: ShopSettings, now: Date): ReservationQuote {
  return {
    deviceId: b.device.id,
    deviceName: b.device.name,
    gameId: b.game?.id ?? null,
    gameTitle: b.game?.title ?? null,
    businessDate: b.businessDate,
    startsAt: b.start.toISOString(),
    endsAt: b.end.toISOString(),
    hours: b.hours,
    players: b.players,
    whenLabel: formatReservationWhen({ businessDate: b.businessDate, scheduledFor: b.start, endsAt: b.end }),
    estimatedAmount: b.estimatedAmount,
    depositPercent: b.depositPercent,
    depositAmount: b.depositAmount,
    payAtVenue: Math.max(0, b.estimatedAmount - b.depositAmount),
    breakdown: b.breakdown,
    tariffName: b.tariff?.name ?? null,
    policyText: cancelPolicy(
      {
        scheduledFor: b.start,
        cancelDeadlineHours: s.reservationCancelDeadlineHours,
        cancelPenaltyPercent: s.reservationCancelPenaltyPercent,
        depositAmount: b.depositAmount,
      },
      now,
    ).text,
  };
}

export async function quoteReservation(
  input: BookingInput,
  now: Date = new Date(),
  customerId?: string,
): Promise<{ ok: true; quote: ReservationQuote } | Fail> {
  const s = await memberHours(customerId,now);
  const p = await prepareBooking(prisma, input, s, now, "online", { ownHoldsOf: customerId });
  return p.ok ? { ok: true, quote: toQuote(p.b, s, now) } : p;
}

// ───────────────────────── Create ─────────────────────────

const newCode = () => "R" + String(randomInt(0, 1_000_000)).padStart(6, "0");

// One transaction: optional pre-steps, the reservation row, ONE createMany for
// its slots and an activity row. Code collisions retry the whole transaction;
// a slot collision becomes the user-facing SLOT_TAKEN error.
async function insertReservation(
  data: Omit<Prisma.ReservationUncheckedCreateInput, "code">,
  slots: Date[],
  before: ((tx: Prisma.TransactionClient) => Promise<void>) | null,
  log: { userId: string | null; action: string; details?: unknown },
): Promise<{ ok: true; id: string; code: string } | Fail> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode();
    try {
      const id = await prisma.$transaction(async (tx) => {
        if (before) await before(tx);
        if(enabled()&&await tx.document.count({where:{OR:[{kind:"holiday"},{kind:"outage",owner:data.deviceId}],at:{lt:new Date(+slots[slots.length-1]+HOUR_MS)},until:{gt:slots[0]}}}))throw new Abort(SLOT_TAKEN)
        const r = await tx.reservation.create({ data: { ...data, code }, select: { id: true } });
        await tx.reservationSlot.createMany({
          data: slots.map((startsAt) => ({ deviceId: data.deviceId, startsAt, reservationId: r.id })),
        });
        await logActivity(tx, { ...log, entityId: r.id });
        return r.id;
      });
      return { ok: true, id, code };
    } catch (e) {
      if (e instanceof Abort) return fail(e.message);
      const t = uniqueTarget(e);
      if (t !== null && isSlotTarget(t)) return fail(SLOT_TAKEN);
      if (t !== null && t.includes("code")) continue;
      throw e;
    }
  }
  return fail("ثبت رزرو ناموفق بود. لطفاً دوباره تلاش کنید.");
}

// Cancels the customer's other unpaid holds ("one checkout at a time").
async function cancelPendingHolds(tx: Prisma.TransactionClient, customerId: string, now: Date, exceptId?: string) {
  const rows = await tx.reservation.findMany({
    where: { customerId, status: "pending_payment", ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  for (const r of rows) {
    const c = await tx.reservation.updateMany({
      where: { id: r.id, status: "pending_payment" },
      data: {
        status: "canceled",
        depositStatus: "none",
        canceledAt: now,
        canceledBy: "customer",
        cancelReason: "جایگزین با انتخاب جدید",
      },
    });
    if (c.count !== 1) continue;
    await tx.reservationSlot.deleteMany({ where: { reservationId: r.id } });
    await tx.reservationPayment.updateMany({ where: { reservationId: r.id, status: "pending" }, data: { status: "canceled" } });
  }
}

export interface BookingCustomer {
  id: string;
  fullName: string;
  phone: string | null;
}

export async function createOnlineReservation(
  customer: BookingCustomer,
  input: BookingInput,
  now: Date = new Date(),
): Promise<{ ok: true; reservationId: string; code: string; next: string } | Fail> {
  if (!customer.fullName.trim()) return fail("لطفاً ابتدا مشخصات خود را تکمیل کنید");
  const s = await memberHours(customer.id,now);
  await syncReservationStatuses(prisma, now);
  const p = await prepareBooking(prisma, input, s, now, "online", { ownHoldsOf: customer.id });
  if (!p.ok) return p;
  const b = p.b;

  // Same selection already on hold → continue with that checkout.
  const same = await prisma.reservation.findFirst({
    where: {
      customerId: customer.id,
      status: "pending_payment",
      deviceId: b.device.id,
      scheduledFor: b.start,
      durationMinutes: b.hours * 60,
    },
    select: { id: true, code: true },
  });
  if (same) return { ok: true, reservationId: same.id, code: same.code ?? "", next: `/reserve/checkout/${same.id}` };

  if ((await countUpcoming(prisma, customer.id, now)) >= MAX_UPCOMING) return fail(TOO_MANY_UPCOMING);

  const paid = b.depositAmount > 0;
  const res = await insertReservation(
    {
      deviceId: b.device.id,
      customerId: customer.id,
      customerName: customer.fullName,
      customerPhone: customer.phone,
      scheduledFor: b.start,
      durationMinutes: b.hours * 60,
      endsAt: b.end,
      businessDate: b.businessDate,
      source: "online",
      gameId: b.game?.id ?? null,
      numberOfPlayers: b.players,
      estimatedAmount: b.estimatedAmount,
      pricingSnapshot: JSON.stringify({
        tariffId: b.tariff?.id ?? null,
        tariffName: b.tariff?.name ?? null,
        hours: b.hours,
        players: b.players,
        breakdown: b.breakdown,
        total: b.estimatedAmount,
      }),
      depositPercent: b.depositPercent,
      depositAmount: b.depositAmount,
      cancelDeadlineHours: s.reservationCancelDeadlineHours,
      cancelPenaltyPercent: s.reservationCancelPenaltyPercent,
      ...(paid
        ? {
            status: "pending_payment",
            depositStatus: "pending",
            // Never outlives the start (same cap as startDepositPaymentCore).
            holdExpiresAt: new Date(Math.min(now.getTime() + s.reservationHoldMinutes * 60_000, b.start.getTime())),
            holdCount: 1,
          }
        : { status: "confirmed", depositStatus: "none", confirmedAt: now }),
    },
    b.slots,
    async (tx) => {
      await syncReservationStatuses(tx, now);
      await cancelPendingHolds(tx, customer.id, now);
    },
    { userId: null, action: "reservation.create", details: { source: "online", deposit: b.depositAmount } },
  );
  if (!res.ok) return res;
  return {
    ok: true,
    reservationId: res.id,
    code: res.code,
    next: paid ? `/reserve/checkout/${res.id}` : `/account/reservations/${res.id}?just=confirmed`,
  };
}

// ───────────────────────── Cancel ─────────────────────────

// 16-digit card, or شبا as IR + 24 digits (Persian digits / spaces / dashes accepted).
export function normalizeRefundDestination(raw: unknown): string | null {
  const v = toLatinDigits(String(raw ?? "")).replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{16}$/.test(v) || /^IR\d{24}$/.test(v)) return v;
  if (/^\d{24}$/.test(v)) return "IR" + v;
  return null;
}
const BAD_DESTINATION = "شماره کارت ۱۶ رقمی یا شبا (IR + ۲۴ رقم) معتبر نیست";

export interface CancelOptions {
  refundMethod?: "wallet" | "card";
  refundDestination?: string;
}

export interface CancelResult {
  ok: true;
  forfeitedAmount: number;
  refundAmount: number;
  refundStatus: string; // none | pending | completed
}

type RefundPlan = { data: Prisma.ReservationUpdateManyMutationInput; walletCredit: number } | Fail;

// How a refund of `amount` is recorded. Test deposits are settled on paper only.
function planRefund(
  amount: number,
  isTest: boolean,
  hasCustomer: boolean,
  opts: CancelOptions,
  now: Date,
  requireDestination: boolean,
): RefundPlan {
  if (isTest) {
    return {
      data: { depositStatus: "refunded", refundStatus: "completed", refundedAt: now, refundReference: TEST_NOTE },
      walletCredit: 0,
    };
  }
  if (opts.refundMethod === "card") {
    const dest = opts.refundDestination ? normalizeRefundDestination(opts.refundDestination) : null;
    if (!dest && (requireDestination || opts.refundDestination)) return fail(BAD_DESTINATION);
    return {
      data: { depositStatus: "refunding", refundStatus: "pending", refundMethod: "card", refundDestination: dest },
      walletCredit: 0,
    };
  }
  if (!hasCustomer) return fail("این رزرو مشتری ثبت‌شده ندارد؛ روش «واریز به کارت» را انتخاب کنید");
  return {
    data: { depositStatus: "refunded", refundStatus: "completed", refundMethod: "wallet", refundedAt: now },
    walletCredit: amount,
  };
}

async function releaseAndLog(
  tx: Prisma.TransactionClient,
  id: string,
  log: { userId: string | null; action: string; details?: unknown },
) {
  await tx.reservationSlot.deleteMany({ where: { reservationId: id } });
  await tx.reservationPayment.updateMany({ where: { reservationId: id, status: "pending" }, data: { status: "canceled" } });
  await logActivity(tx, { ...log, entityId: id });
}

// Owner cancel (§10.9): unpaid holds any time; confirmed until the SNAPSHOT
// deadline, splitting the paid deposit by the SNAPSHOT penalty.
export async function cancelReservationByCustomer(
  customerId: string,
  id: string,
  opts: CancelOptions = {},
  now: Date = new Date(),
): Promise<CancelResult | Fail> {
  await syncReservationStatuses(prisma, now);
  const r = await prisma.reservation.findFirst({ where: { id: String(id ?? ""), customerId } });
  if (!r) return fail(NOT_FOUND);
  const base = { status: "canceled", canceledAt: now, canceledBy: "customer", cancelReason: "لغو توسط مشتری" };

  if (r.status === "pending_payment" || r.status === "expired") {
    return runTx(async (tx) => {
      const c = await tx.reservation.updateMany({
        where: { id: r.id, status: r.status },
        data: { ...base, depositStatus: "none" },
      });
      if (c.count !== 1) throw new Abort(STALE);
      await releaseAndLog(tx, r.id, { userId: null, action: "reservation.cancel", details: { by: "customer", from: r.status } });
      return { ok: true as const, forfeitedAmount: 0, refundAmount: 0, refundStatus: "none" };
    });
  }
  if (r.status !== "confirmed" && r.status !== "pending") return fail("این رزرو قابل لغو نیست");
  const policy = cancelPolicy(r, now);
  if (!policy.cancellable) return fail(`مهلت لغو این رزرو (${policy.untilLabel}) گذشته است`);

  const deposit = r.depositStatus === "paid" ? r.depositAmount : 0;
  const { forfeit, refund } = computeCancelSplit(deposit, r.cancelPenaltyPercent);
  let plan: RefundPlan = { data: deposit > 0 ? { depositStatus: "forfeited" } : {}, walletCredit: 0 };
  if (refund > 0) plan = planRefund(refund, r.depositIsTest, true, opts, now, true);
  if ("ok" in plan) return plan;
  const { data, walletCredit } = plan;

  return runTx(async (tx) => {
    const c = await tx.reservation.updateMany({
      where: { id: r.id, status: r.status, depositStatus: r.depositStatus },
      data: { ...base, ...data, forfeitedAmount: forfeit, refundAmount: refund },
    });
    if (c.count !== 1) throw new Abort(STALE);
    if (walletCredit > 0) {
      await wallet(tx,customerId,customerId,walletCredit,randomUUID(),"اصلاح بیعانه رزرو","deposit");
    }
    await releaseAndLog(tx, r.id, {
      userId: null,
      action: "reservation.cancel",
      details: { by: "customer", forfeit, refund, method: data.refundMethod ?? null, test: r.depositIsTest },
    });
    return { ok: true as const, forfeitedAmount: forfeit, refundAmount: refund, refundStatus: String(data.refundStatus ?? "none") };
  });
}

// Staff cancel (§10.9): only pending_payment | confirmed | pending; a paid
// deposit is refunded in full through the conditional paid → refunding/refunded.
export async function cancelReservationByStaffCore(
  actorId: string,
  id: string,
  opts: CancelOptions & { reason?: string } = {},
  now: Date = new Date(),
): Promise<CancelResult | Fail> {
  await syncReservationStatuses(prisma, now);
  const r = await prisma.reservation.findUnique({ where: { id: String(id ?? "") } });
  if (!r) return fail(NOT_FOUND);
  if (!["pending_payment", "confirmed", "pending"].includes(r.status)) {
    return fail("این رزرو در این وضعیت قابل لغو نیست");
  }
  const reason = String(opts.reason ?? "").trim().slice(0, 300) || "لغو توسط مجموعه";
  const refund = r.status !== "pending_payment" && r.depositStatus === "paid" ? r.depositAmount : 0;
  let plan: RefundPlan = { data: r.status === "pending_payment" ? { depositStatus: "none" } : {}, walletCredit: 0 };
  if (refund > 0) plan = planRefund(refund, r.depositIsTest, !!r.customerId, opts, now, false);
  if ("ok" in plan) return plan;
  const { data, walletCredit } = plan;

  return runTx(async (tx) => {
    const c = await tx.reservation.updateMany({
      where: { id: r.id, status: r.status, depositStatus: r.depositStatus },
      data: {
        status: "canceled",
        canceledAt: now,
        canceledBy: "staff",
        cancelReason: reason,
        ...data,
        ...(refund > 0 ? { refundAmount: refund, forfeitedAmount: 0 } : {}),
      },
    });
    if (c.count !== 1) throw new Abort(STALE);
    if (walletCredit > 0 && r.customerId) {
      await wallet(tx,actorId,r.customerId,walletCredit,randomUUID(),"اصلاح بیعانه رزرو","deposit");
    }
    await releaseAndLog(tx, r.id, {
      userId: actorId,
      action: "reservation.cancel",
      details: { by: "staff", reason, refund, method: data.refundMethod ?? null, test: r.depositIsTest },
    });
    return { ok: true as const, forfeitedAmount: 0, refundAmount: refund, refundStatus: String(data.refundStatus ?? "none") };
  });
}

// ───────────────────────── Floor operations ─────────────────────────

export interface CheckInClaim {
  id: string;
  code: string | null;
  prevStatus: string;
  prevDepositStatus: string;
  prevForfeited: number;
  credited: number;
  checkedInAt: Date;
  customerId: string | null;
  customerName: string | null;
  deviceId: string;
  numberOfPlayers: number;
  platformTariffId: string | null;
  restoredSlots: Date[]; // hours a no-show undo took back (revert releases them again)
}

// Claims the reservation (→ started, deposit → applied). Without a linked session,
// a real deposit is transferred to the wallet; with a session it settles its invoice.
// Window: confirmed/pending from start − 60 min to end; no_show until end + 24 h (undo).
export async function claimCheckIn(
  actorId: string,
  id: string,
  opts: { requireFreeDevice: boolean; creditToWallet?: boolean },
  now: Date = new Date(),
): Promise<{ ok: true; claim: CheckInClaim } | Fail> {
  const r = await prisma.reservation.findUnique({
    where: { id: String(id ?? "") },
    include: { device: { include: { platform: true } } },
  });
  if (!r) return fail(NOT_FOUND);
  if (r.source === "block") return fail("این زمان مسدود شده است و ورود مشتری ندارد");
  const t = now.getTime();
  const end = endOf(r).getTime();
  if (r.status === "confirmed" || r.status === "pending") {
    if (t < r.scheduledFor.getTime() - HOUR_MS || t > end) {
      return fail("ورود فقط از یک ساعت قبل از شروع تا پایان زمان رزرو ممکن است");
    }
  } else if (r.status === "no_show") {
    if (t > end + 24 * HOUR_MS) return fail("مهلت ثبت ورود برای این رزرو گذشته است");
  } else {
    return fail("این رزرو در وضعیت قابل ورود نیست");
  }
  if (opts.requireFreeDevice && (!r.device.active || !["free", "reserved"].includes(r.device.status))) {
    return fail("دستگاه در حال استفاده است یا غیرفعال است. ابتدا جلسه‌ی فعلی را ببندید.");
  }

  const applies = r.depositStatus === "paid" || r.depositStatus === "forfeited";
  const credited = opts.creditToWallet !== false && applies && !r.depositIsTest && r.depositAmount > 0 && r.customerId ? r.depositAmount : 0;
  // Undoing a no-show takes back the remaining hours markNoShow released.
  const remaining = r.status === "no_show" ? slotStartsOf(r).filter((d) => d.getTime() + HOUR_MS > t) : [];
  let res: { ok: true; restored: Date[] } | Fail;
  try {
    res = await runTx(async (tx) => {
      const c = await tx.reservation.updateMany({
        where: { id: r.id, status: r.status, depositStatus: r.depositStatus },
        data: {
          status: "started",
          checkedInAt: now,
          ...(applies ? { depositStatus: "applied", forfeitedAmount: 0 } : {}),
        },
      });
      if (c.count !== 1) throw new Abort(STALE);
      let restored: Date[] = [];
      if (remaining.length) {
        const held = new Set(
          (await tx.reservationSlot.findMany({ where: { reservationId: r.id }, select: { startsAt: true } })).map((x) =>
            x.startsAt.getTime(),
          ),
        );
        restored = remaining.filter((d) => !held.has(d.getTime()));
        // No skipDuplicates: an hour someone else booked meanwhile must fail (P2002 → rollback).
        if (restored.length) {
          await tx.reservationSlot.createMany({
            data: restored.map((startsAt) => ({ deviceId: r.deviceId, startsAt, reservationId: r.id })),
          });
        }
      }
      if (credited > 0) {
        await wallet(tx,actorId,r.customerId!,credited,randomUUID(),"اصلاح بیعانه رزرو","deposit");
      }
      await logActivity(tx, {
        userId: actorId,
        action: "reservation.checkin",
        entityId: r.id,
        details: { from: r.status, credited, test: r.depositIsTest, restoredSlots: restored.length },
      });
      return { ok: true as const, restored };
    });
  } catch (e) {
    const target = uniqueTarget(e);
    if (target !== null && isSlotTarget(target)) return fail("بخشی از زمان این رزرو به رزرو دیگری داده شده است");
    throw e;
  }
  if (!res.ok) return res;
  return {
    ok: true,
    claim: {
      id: r.id,
      code: r.code,
      prevStatus: r.status,
      prevDepositStatus: r.depositStatus,
      prevForfeited: r.forfeitedAmount,
      credited,
      checkedInAt: now,
      customerId: r.customerId,
      customerName: r.customerName,
      deviceId: r.deviceId,
      numberOfPlayers: r.numberOfPlayers,
      platformTariffId: r.device.platform?.tariffId ?? null,
      restoredSlots: res.restored,
    },
  };
}

// Undo a claim when starting the session failed (conditional on our own claim).
export async function revertCheckIn(claim: CheckInClaim, actorId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const c = await tx.reservation.updateMany({
      // checkedInAt identifies our claim; the lazy sync may already have moved it started → completed.
      where: { id: claim.id, status: { in: ["started", "completed"] }, checkedInAt: claim.checkedInAt },
      data: {
        status: claim.prevStatus,
        depositStatus: claim.prevDepositStatus,
        forfeitedAmount: claim.prevForfeited,
        checkedInAt: null,
      },
    });
    if (c.count !== 1) return;
    if (claim.restoredSlots.length) {
      await tx.reservationSlot.deleteMany({ where: { reservationId: claim.id, startsAt: { in: claim.restoredSlots } } });
    }
    if (claim.credited > 0 && claim.customerId) {
      await wallet(tx,"system",claim.customerId,-claim.credited,randomUUID(),"اصلاح بیعانه رزرو","deposit");
    }
    await logActivity(tx, { userId: actorId, action: "reservation.checkin_revert", entityId: claim.id, details: { credited: claim.credited } });
  });
}

export async function markNoShowCore(
  actorId: string,
  id: string,
  now: Date = new Date(),
): Promise<{ ok: true; forfeitedAmount: number } | Fail> {
  const s = await getSettings();
  const r = await prisma.reservation.findUnique({ where: { id: String(id ?? "") } });
  if (!r) return fail(NOT_FOUND);
  if (r.source === "block" || (r.status !== "confirmed" && r.status !== "pending")) {
    return fail("این رزرو در وضعیت قابل ثبت عدم حضور نیست");
  }
  if (now.getTime() < r.scheduledFor.getTime() + s.reservationNoShowGraceMinutes * 60_000) {
    return fail(`عدم حضور را می‌توان ${toPersianDigits(s.reservationNoShowGraceMinutes)} دقیقه پس از شروع رزرو ثبت کرد`);
  }
  const paid = r.depositStatus === "paid" && r.depositAmount > 0;
  return runTx(async (tx) => {
    const c = await tx.reservation.updateMany({
      where: { id: r.id, status: r.status, depositStatus: r.depositStatus },
      data: { status: "no_show", ...(paid ? { depositStatus: "forfeited", forfeitedAmount: r.depositAmount } : {}) },
    });
    if (c.count !== 1) throw new Abort(STALE);
    // Remaining hours become bookable again.
    await tx.reservationSlot.deleteMany({ where: { reservationId: r.id, startsAt: { gte: now } } });
    await logActivity(tx, { userId: actorId, action: "reservation.no_show", entityId: r.id, details: { forfeited: paid ? r.depositAmount : 0 } });
    return { ok: true as const, forfeitedAmount: paid ? r.depositAmount : 0 };
  });
}

const cleanRef = (s: unknown) => String(s ?? "").trim().slice(0, 100) || null;

// Reservation-level card refund done by staff: refunding → refunded.
export async function markRefundCompletedCore(
  actorId: string,
  id: string,
  reference: string,
  now: Date = new Date(),
): Promise<{ ok: true } | Fail> {
  const ref = cleanRef(reference);
  return runTx(async (tx) => {
    const c = await tx.reservation.updateMany({
      where: { id: String(id ?? ""), refundStatus: "pending", depositStatus: "refunding" },
      data: { refundStatus: "completed", depositStatus: "refunded", refundedAt: now, refundReference: ref },
    });
    if (c.count !== 1) throw new Abort("این عودت قبلاً ثبت شده یا وجود ندارد");
    await logActivity(tx, { userId: actorId, action: "reservation.refund_done", entityId: String(id), details: { reference: ref } });
    return { ok: true as const };
  });
}

// Payment-level refund (duplicate / late / orphan payment): refund_pending → refunded.
export async function markPaymentRefundedCore(
  actorId: string,
  paymentId: string,
  reference: string,
  now: Date = new Date(),
): Promise<{ ok: true } | Fail> {
  const ref = cleanRef(reference);
  const p = await prisma.reservationPayment.findUnique({ where: { id: String(paymentId ?? "") } });
  if (!p) return fail("پرداخت پیدا نشد");
  return runTx(async (tx) => {
    const c = await tx.reservationPayment.updateMany({
      where: { id: p.id, status: "refund_pending" },
      data: { status: "refunded", refundedAt: now, refundReference: ref },
    });
    if (c.count !== 1) throw new Abort("این عودت قبلاً ثبت شده یا وجود ندارد");
    await logActivity(tx, {
      userId: actorId,
      action: "reservation.payment_refund_done",
      entityId: p.reservationId,
      details: { paymentId: p.id, amount: p.amount, reference: ref },
    });
    return { ok: true as const };
  });
}

// ───────────────────────── Deposit payment ─────────────────────────

async function deviceStillEligible(db: Db, deviceId: string, gameId: string | null): Promise<boolean> {
  const n = await db.device.count({
    where: {
      id: deviceId,
      ...ELIGIBLE_DEVICE,
      ...(gameId ? { games: { some: { gameId, game: { active: true } } } } : {}),
    },
  });
  return n === 1;
}

function retryUrlFor(r: { gameId: string | null; businessDate: string | null; device: { platformId: string | null } }) {
  const q = new URLSearchParams();
  if (r.device.platformId) q.set("platform", r.device.platformId);
  if (r.gameId) q.set("game", r.gameId);
  if (r.businessDate) q.set("date", r.businessDate);
  return "/reserve" + (q.size ? "?" + q.toString() : "");
}

export type StartPaymentResult = { ok: true; redirectUrl: string } | { ok: false; error: string; retryUrl?: string };

// Creates a payment for the owner's pending_payment reservation, re-holding an
// expired one when its hours are still free (§10.7).
export async function startDepositPaymentCore(
  customerId: string,
  id: string,
  now: Date = new Date(),
): Promise<StartPaymentResult> {
  const s = await getSettings();
  const gw = getReservationGateway(s.reservationPaymentProvider);
  if ("error" in gw) return fail(gw.error);
  await syncReservationStatuses(prisma, now);
  const r = await prisma.reservation.findFirst({
    where: { id: String(id ?? ""), customerId },
    include: { device: { select: { platformId: true } } },
  });
  if (!r) return fail(NOT_FOUND);
  if (r.depositAmount <= 0) return fail("این رزرو نیازی به پرداخت بیعانه ندارد");
  const rehold = r.status === "expired";
  if (r.status !== "pending_payment" && !rehold) return fail("این رزرو در انتظار پرداخت نیست");
  const retryUrl = retryUrlFor(r);
  // Too close to (or past) the start: never extend or pay a hold, re-held or not.
  if (r.scheduledFor.getTime() < now.getTime() + s.reservationMinLeadMinutes * 60_000) return { ok: false, error: SLOT_GONE, retryUrl };
  if (rehold) {
    if (r.holdCount >= MAX_HOLDS) return { ok: false, error: "مهلت پرداخت این رزرو به پایان رسیده است؛ لطفاً دوباره زمان انتخاب کنید", retryUrl };
    if (!(await deviceStillEligible(prisma, r.deviceId, r.gameId))) return { ok: false, error: SLOT_GONE, retryUrl };
    if ((await countUpcoming(prisma, customerId, now, r.id)) >= MAX_UPCOMING) return fail(TOO_MANY_UPCOMING);
  }

  const token = randomBytes(32).toString("base64url");
  const started = await gw.start({
    paymentToken: token,
    amount: r.depositAmount,
    description: `بیعانه رزرو ${r.code ?? ""}`.trim(),
    callbackPath: "/reserve/callback?token=" + token,
  });
  if ("error" in started) return fail(started.error);

  // A hold never outlives the start time.
  const cap = (ms: number) => new Date(Math.min(ms, r.scheduledFor.getTime()));
  const minHold = now.getTime() + Math.max(MIN_PAY_HOLD_MS, s.reservationHoldMinutes * 60_000);
  try {
    await prisma.$transaction(async (tx) => {
      if (rehold) {
        await cancelPendingHolds(tx, customerId, now, r.id);
        const c = await tx.reservation.updateMany({
          where: { id: r.id, status: "expired" },
          data: { status: "pending_payment", depositStatus: "pending", holdCount: { increment: 1 }, holdExpiresAt: cap(minHold) },
        });
        if (c.count !== 1) throw new Abort(STALE);
        await tx.reservationSlot.createMany({
          data: slotStartsOf(r).map((startsAt) => ({ deviceId: r.deviceId, startsAt, reservationId: r.id })),
        });
      } else {
        const hold = Math.max(r.holdExpiresAt?.getTime() ?? 0, now.getTime() + MIN_PAY_HOLD_MS);
        const c = await tx.reservation.updateMany({
          where: { id: r.id, status: "pending_payment" },
          data: { holdExpiresAt: cap(hold) },
        });
        if (c.count !== 1) throw new Abort(STALE);
      }
      await tx.reservationPayment.updateMany({ where: { reservationId: r.id, status: "pending" }, data: { status: "canceled" } });
      await tx.reservationPayment.create({
        data: { reservationId: r.id, amount: r.depositAmount, provider: gw.name, token },
      });
    });
  } catch (e) {
    if (e instanceof Abort) return fail(e.message);
    const t = uniqueTarget(e);
    if (t !== null && isSlotTarget(t)) return { ok: false, error: SLOT_GONE, retryUrl };
    throw e;
  }
  return { ok: true, redirectUrl: started.redirectUrl };
}

// Gateway callback (§10.8). Returns the relative Location to 303 to. Does not
// need the customer cookie. Safe to call repeatedly with the same token.
export async function settlePaymentCallback(token: string, now: Date = new Date()): Promise<string> {
  const payment = token ? await prisma.reservationPayment.findUnique({ where: { token } }) : null;
  if (!payment) return "/account/reservations";
  const rid = payment.reservationId;
  const detail = `/account/reservations/${rid}?just=paid`;
  const failedPage = `/reserve/failed/${rid}`;
  if (["completed", "refund_pending", "refunded"].includes(payment.status)) return detail;

  const gw = getReservationGateway(payment.provider);
  if ("error" in gw) return `${failedPage}?check=1`;
  let v;
  try {
    v = await gw.verify(payment);
  } catch {
    v = { paid: false, transportError: true };
  }
  if (v.transportError) return `${failedPage}?check=1`;

  const amountOk = v.amount == null || Math.abs(v.amount - payment.amount) < 1;
  if (!v.paid || !amountOk) {
    await prisma.reservationPayment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: {
        status: "failed",
        failReason: !amountOk ? "مبلغ پرداختی با مبلغ سفارش مطابقت ندارد" : (v.error ?? "پرداخت ناموفق بود"),
      },
    });
    const r = await prisma.reservation.findUnique({ where: { id: rid }, select: { status: true } });
    return r && (r.status === "pending_payment" || r.status === "expired") ? failedPage : `/account/reservations/${rid}`;
  }

  const isTest = payment.provider === "mock";
  const paidData = { paidAt: now, refId: v.refId ?? null, cardMask: v.cardMask ?? null };
  // Duplicate / late / orphan payments are refunded at the PAYMENT level; mock ones settle on paper.
  const refundData = isTest
    ? { status: "refunded", refundedAt: now, refundReference: TEST_NOTE }
    : { status: "refund_pending" };
  const settleable = { in: ["pending", "failed", "canceled"] };
  const confirmData = { status: "confirmed", depositStatus: "paid", confirmedAt: now, depositIsTest: isTest };
  const systemCancel = async (tx: Prisma.TransactionClient, from: string, reason: string) => {
    const c = await tx.reservation.updateMany({
      where: { id: rid, status: from },
      data: { status: "canceled", depositStatus: "none", canceledBy: "system", canceledAt: now, cancelReason: reason },
    });
    if (c.count === 1) await tx.reservationSlot.deleteMany({ where: { reservationId: rid } });
  };
  const log = (tx: Prisma.TransactionClient, action: string) =>
    logActivity(tx, { userId: null, action, entityId: rid, details: { paymentId: payment.id, amount: payment.amount, test: isTest } });

  try {
    await prisma.$transaction(async (tx) => {
      const c = await tx.reservationPayment.updateMany({
        where: { id: payment.id, status: settleable },
        data: { status: "completed", ...paidData },
      });
      if (c.count !== 1) return; // settled by a concurrent callback
      const r = await tx.reservation.findUniqueOrThrow({ where: { id: rid } });

      if (r.status === "pending_payment") {
        // Paid after the start: refund instead of confirming an hour that is already gone.
        if (r.scheduledFor <= now) {
          await systemCancel(tx, "pending_payment", LATE_TIME_REASON);
        } else {
          const ok = await tx.reservation.updateMany({ where: { id: rid, status: "pending_payment" }, data: confirmData });
          if (ok.count === 1) return log(tx, "reservation.payment");
        }
      } else if (r.status === "expired") {
        if (r.customerId && (await countUpcoming(tx, r.customerId, now, rid)) >= MAX_UPCOMING) {
          await systemCancel(tx, "expired", LIMIT_REASON);
        } else if (r.scheduledFor > now && (await deviceStillEligible(tx, r.deviceId, r.gameId))) {
          const ok = await tx.reservation.updateMany({ where: { id: rid, status: "expired" }, data: confirmData });
          if (ok.count === 1) {
            // P2002 here rolls tx1 back → handled below (tx2).
            await tx.reservationSlot.createMany({
              data: slotStartsOf(r).map((startsAt) => ({ deviceId: r.deviceId, startsAt, reservationId: rid })),
            });
            return log(tx, "reservation.payment");
          }
        } else {
          await systemCancel(tx, "expired", LATE_SLOT_REASON);
        }
      }
      // Anything else (canceled, confirmed by another payment, no_show, …): refund this payment.
      await tx.reservationPayment.update({ where: { id: payment.id }, data: refundData });
      await log(tx, "reservation.payment_refund");
    });
  } catch (e) {
    const t = uniqueTarget(e);
    if (t === null || !isSlotTarget(t)) throw e;
    // The hour was taken while unpaid: system-cancel and refund the payment.
    await prisma.$transaction(async (tx) => {
      const c = await tx.reservationPayment.updateMany({
        where: { id: payment.id, status: settleable },
        data: { ...paidData, ...refundData },
      });
      if (c.count !== 1) return;
      await systemCancel(tx, "expired", LATE_SLOT_REASON);
      await log(tx, "reservation.payment_refund");
    });
  }
  return detail;
}

// ───────────────────────── Customer views ─────────────────────────

const viewInclude = {
  device: {
    select: {
      id: true,
      name: true,
      label: true,
      color: true,
      platform: { select: { id: true, name: true, shortName: true, icon: true, color: true } },
    },
  },
  game: { select: { id: true, title: true, genre: true, coverImage: true } },
  payments: { orderBy: { createdAt: "desc" } },
} satisfies Prisma.ReservationInclude;

type ViewRow = Prisma.ReservationGetPayload<{ include: typeof viewInclude }>;

export interface ReservationPaymentView {
  id: string;
  amount: number;
  status: string;
  statusLabel: string;
  statusBadge: string;
  isTest: boolean;
  refId: string | null;
  cardMask: string | null;
  failReason: string | null;
  refundReference: string | null;
  createdAtLabel: string;
  paidAtLabel: string | null;
  refundedAtLabel: string | null;
}

export interface ReservationView {
  id: string;
  code: string | null;
  source: string;
  status: string;
  statusLabel: string;
  statusBadge: string;
  depositStatus: string;
  depositLabel: string;
  depositBadge: string;
  depositIsTest: boolean;
  whenLabel: string;          // formatReservationWhen
  businessDate: string | null;
  scheduledFor: string;       // ISO
  endsAt: string;             // ISO
  hours: number;
  players: number;
  device: { id: string; name: string; label: string; color: string };
  platform: { id: string; name: string; shortName: string; icon: string | null; color: string } | null;
  game: { id: string; title: string; genre: string | null; coverImage: string | null } | null;
  customerName: string | null;
  customerPhone: string | null;
  estimatedAmount: number;
  depositPercent: number;
  depositAmount: number;
  payAtVenue: number;         // estimate − deposit
  breakdown: BreakdownItem[];
  tariffName: string | null;
  forfeitedAmount: number;
  refundAmount: number;
  refundStatus: string;
  refundStatusLabel: string;
  refundMethod: string | null;
  refundMethodLabel: string;
  refundDestinationMasked: string | null;
  refundReference: string | null;
  refundedAtLabel: string | null;
  holdExpiresAt: string | null;
  holdRemainingSec: number;   // use for the checkout countdown (no client clock parsing)
  policy: { cancellable: boolean; untilLabel: string; penaltyPercent: number; text: string };
  canCancel: boolean;
  cancelBlockedReason: string | null;
  cancelPreview: { forfeitAmount: number; refundAmount: number; needsRefundMethod: boolean; text: string };
  canPay: boolean;            // show "تکمیل پرداخت بیعانه" / "تلاش دوباره"
  latestPendingToken: string | null; // for "بررسی مجدد پرداخت" (/reserve/callback?token=…)
  hero: "confirmed" | "lost" | null; // with ?just=…: success hero / "زمان از دست رفت" hero
  lostRefundAmount: number;
  payments: ReservationPaymentView[];
  canceledBy: string | null;
  cancelReason: string | null;
  createdAtLabel: string;
}

function maskDestination(d: string | null): string | null {
  if (!d) return null;
  return (d.startsWith("IR") ? "IR…" : "•••• ") + d.slice(-4);
}

function toView(r: ViewRow, now: Date): ReservationView {
  const st = reservationStatusLabel(r.status);
  const ds = depositStatusLabel(r.depositStatus, r.depositIsTest);
  const end = endOf(r);
  const snap = parseJson<{ breakdown?: BreakdownItem[]; tariffName?: string | null }>(r.pricingSnapshot, {});
  const policy = cancelPolicy(r, now);
  const unpaid = r.status === "pending_payment" || r.status === "expired";
  const booked = r.status === "confirmed" || r.status === "pending";
  const deposit = r.depositStatus === "paid" ? r.depositAmount : 0;
  const split = computeCancelSplit(deposit, r.cancelPenaltyPercent);
  const canCancel = r.source !== "block" && (unpaid || (booked && policy.cancellable));
  const lost = r.payments.filter((p) => p.status === "refund_pending" || p.status === "refunded");
  const at = (d: Date | null) => (d ? formatInstant(d) : null);
  return {
    id: r.id,
    code: r.code,
    source: r.source,
    status: r.status,
    statusLabel: st.label,
    statusBadge: st.badge,
    depositStatus: r.depositStatus,
    depositLabel: ds.label,
    depositBadge: ds.badge,
    depositIsTest: r.depositIsTest,
    whenLabel: formatReservationWhen(r),
    businessDate: r.businessDate,
    scheduledFor: r.scheduledFor.toISOString(),
    endsAt: end.toISOString(),
    hours: Math.round(r.durationMinutes / 60),
    players: r.numberOfPlayers,
    device: { id: r.device.id, name: r.device.name, label: r.device.label, color: r.device.color },
    platform: r.device.platform,
    game: r.game,
    customerName: r.customerName,
    customerPhone: r.customerPhone,
    estimatedAmount: r.estimatedAmount,
    depositPercent: r.depositPercent,
    depositAmount: r.depositAmount,
    payAtVenue: Math.max(0, r.estimatedAmount - r.depositAmount),
    breakdown: snap.breakdown ?? [],
    tariffName: snap.tariffName ?? null,
    forfeitedAmount: r.forfeitedAmount,
    refundAmount: r.refundAmount,
    refundStatus: r.refundStatus,
    refundStatusLabel: refundStatusLabel(r.refundStatus).label,
    refundMethod: r.refundMethod,
    refundMethodLabel: refundMethodLabel(r.refundMethod),
    refundDestinationMasked: maskDestination(r.refundDestination),
    refundReference: r.refundReference,
    refundedAtLabel: at(r.refundedAt),
    holdExpiresAt: r.holdExpiresAt?.toISOString() ?? null,
    holdRemainingSec:
      r.status === "pending_payment" && r.holdExpiresAt
        ? Math.max(0, Math.floor((r.holdExpiresAt.getTime() - now.getTime()) / 1000))
        : 0,
    policy: { cancellable: policy.cancellable, untilLabel: policy.untilLabel, penaltyPercent: policy.penaltyPercent, text: policy.text },
    canCancel,
    cancelBlockedReason:
      booked && !policy.cancellable
        ? `مهلت لغو این رزرو (${policy.untilLabel}) گذشته است` +
          (r.depositStatus === "paid" && r.depositAmount > 0 ? "؛ در صورت عدم حضور، بیعانه سوخت می‌شود." : ".")
        : null,
    cancelPreview: unpaid
      ? { forfeitAmount: 0, refundAmount: 0, needsRefundMethod: false, text: "این رزرو هنوز پرداخت نشده و بدون هزینه لغو می‌شود." }
      : {
          forfeitAmount: split.forfeit,
          refundAmount: split.refund,
          needsRefundMethod: split.refund > 0 && !r.depositIsTest,
          text: cancelPreviewText(deposit, r.cancelPenaltyPercent),
        },
    canPay:
      r.depositAmount > 0 &&
      r.scheduledFor > now &&
      (r.status === "pending_payment" || (r.status === "expired" && r.holdCount < MAX_HOLDS)),
    latestPendingToken: r.payments.find((p) => p.status === "pending")?.token ?? null,
    hero: booked ? "confirmed" : r.status === "canceled" && lost.length ? "lost" : null,
    lostRefundAmount: lost.reduce((a, p) => a + p.amount, 0),
    payments: r.payments.map((p) => {
      const ps = paymentStatusLabel(p.status);
      return {
        id: p.id,
        amount: p.amount,
        status: p.status,
        statusLabel: ps.label,
        statusBadge: ps.badge,
        isTest: p.provider === "mock",
        refId: p.refId,
        cardMask: p.cardMask,
        failReason: p.failReason,
        refundReference: p.refundReference,
        createdAtLabel: formatInstant(p.createdAt),
        paidAtLabel: at(p.paidAt),
        refundedAtLabel: at(p.refundedAt),
      };
    }),
    canceledBy: r.canceledBy,
    cancelReason: r.cancelReason,
    createdAtLabel: formatInstant(r.createdAt),
  };
}

export type CustomerReservationFilter = "all" | "upcoming" | "past" | "canceled";

export async function listCustomerReservations(
  customerId: string,
  filter: CustomerReservationFilter = "all",
  now: Date = new Date(),
): Promise<ReservationView[]> {
  await syncReservationStatuses(prisma, now);
  const where: Prisma.ReservationWhereInput =
    filter === "upcoming"
      ? { status: { in: ["pending_payment", "confirmed", "pending", "started"] }, endsAt: { gt: now } }
      : filter === "past"
        ? { status: { in: ["completed", "no_show"] } }
        : filter === "canceled"
          ? { status: { in: ["canceled", "expired"] } }
          : {};
  const rows = await prisma.reservation.findMany({
    where: { customerId, ...where },
    include: viewInclude,
    orderBy: { scheduledFor: filter === "upcoming" ? "asc" : "desc" },
    take: 50,
  });
  return rows.map((r) => toView(r, now));
}

// Owner-scoped: returns null for someone else's reservation (render 404).
export async function getCustomerReservation(
  customerId: string,
  id: string,
  now: Date = new Date(),
): Promise<ReservationView | null> {
  await syncReservationStatuses(prisma, now);
  const r = await prisma.reservation.findFirst({ where: { id: String(id ?? ""), customerId }, include: viewInclude });
  return r ? toView(r, now) : null;
}

// ───────────────────────── Staff ─────────────────────────

export type StaffReservationFilter = "all" | "upcoming" | "refunds";

export interface StaffReservationRow {
  id: string;
  code: string | null;
  source: string;
  status: string;
  statusLabel: string;
  statusBadge: string;
  depositStatus: string;
  depositLabel: string;
  depositBadge: string;
  depositIsTest: boolean;
  whenLabel: string;
  timeRangeLabel: string;
  scheduledFor: string;
  endsAt: string;
  hours: number;
  players: number;
  device: { id: string; name: string; label: string; color: string; status: string; active: boolean };
  deviceUnavailable: boolean; // "دستگاه غیرفعال" highlight
  customer: { id: string; fullName: string; phone: string | null } | null;
  customerName: string | null;
  customerPhone: string | null;
  game: string | null;
  estimatedAmount: number;
  depositAmount: number;
  forfeitedAmount: number;
  refundAmount: number;
  refundStatus: string;
  refundMethod: string | null;
  refundMethodLabel: string;
  refundDestination: string | null; // full, staff need it to pay
  staffNote: string | null;
  canceledBy: string | null;
  cancelReason: string | null;
  canCheckIn: boolean;
  canNoShow: boolean;
  canCancel: boolean;
  cancelNeedsRefundMethod: boolean; // paid real deposit → ask wallet/card
  canMarkRefund: boolean;
}

export interface StaffPaymentRefundRow {
  id: string;
  reservationId: string;
  code: string | null;
  customerName: string | null;
  customerPhone: string | null;
  amount: number;
  isTest: boolean;
  createdAtLabel: string;
  paidAtLabel: string | null;
}

export interface StaffReservationList {
  date: string;
  dateLabel: string;
  dates: BookableDate[];
  rows: StaffReservationRow[];
  paymentRefunds: StaffPaymentRefundRow[];
  pendingRefundCount: number;
}

export async function listReservationsForStaffCore(
  input: { date?: string | null; filter?: StaffReservationFilter | null } = {},
  now: Date = new Date(),
): Promise<StaffReservationList> {
  const s = await getSettings();
  await syncReservationStatuses(prisma, now);
  const dates = bookableDates(now, s);
  const date = input.date && parseDateKey(input.date) ? input.date : dates[0].date;
  const filter = input.filter ?? "all";
  const day = parseDateKey(date)!;
  const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);

  const where: Prisma.ReservationWhereInput =
    filter === "refunds"
      ? { refundStatus: "pending" }
      : {
          OR: [{ businessDate: date }, { businessDate: null, scheduledFor: { gte: day, lt: dayEnd } }],
          ...(filter === "upcoming"
            ? { status: { in: ["pending_payment", "confirmed", "pending", "started"] } }
            : {}),
        };
  const rows = await prisma.reservation.findMany({
    where,
    include: {
      device: { select: { id: true, name: true, label: true, color: true, status: true, active: true } },
      customer: { select: { id: true, fullName: true, phone: true } },
      game: { select: { title: true } },
    },
    orderBy: { scheduledFor: "asc" },
    take: 300,
  });
  const payRefunds = await prisma.reservationPayment.findMany({
    where: { status: "refund_pending" },
    include: { reservation: { select: { code: true, customerName: true, customerPhone: true } } },
    orderBy: { createdAt: "asc" },
  });
  const resRefundCount = await prisma.reservation.count({ where: { refundStatus: "pending" } });

  const t = now.getTime();
  return {
    date,
    dateLabel: formatDateLabel(date, true),
    dates,
    rows: rows.map((r) => {
      const st = reservationStatusLabel(r.status);
      const ds = depositStatusLabel(r.depositStatus, r.depositIsTest);
      const end = endOf(r);
      const bd = r.businessDate ?? date;
      const booked = r.status === "confirmed" || r.status === "pending";
      const person = r.source !== "block";
      return {
        id: r.id,
        code: r.code,
        source: r.source,
        status: r.status,
        statusLabel: r.source === "block" && booked ? "مسدود" : st.label,
        statusBadge: r.source === "block" && booked ? "badge-muted" : st.badge,
        depositStatus: r.depositStatus,
        depositLabel: ds.label,
        depositBadge: ds.badge,
        depositIsTest: r.depositIsTest,
        whenLabel: formatReservationWhen(r),
        timeRangeLabel: formatTimeRange(r.scheduledFor, end, bd),
        scheduledFor: r.scheduledFor.toISOString(),
        endsAt: end.toISOString(),
        hours: Math.round(r.durationMinutes / 60),
        players: r.numberOfPlayers,
        device: r.device,
        deviceUnavailable: !r.device.active || r.device.status === "out_of_service",
        customer: r.customer,
        customerName: r.customerName,
        customerPhone: r.customerPhone,
        game: r.game?.title ?? null,
        estimatedAmount: r.estimatedAmount,
        depositAmount: r.depositAmount,
        forfeitedAmount: r.forfeitedAmount,
        refundAmount: r.refundAmount,
        refundStatus: r.refundStatus,
        refundMethod: r.refundMethod,
        refundMethodLabel: refundMethodLabel(r.refundMethod),
        refundDestination: r.refundDestination,
        staffNote: r.staffNote,
        canceledBy: r.canceledBy,
        cancelReason: r.cancelReason,
        canCheckIn:
          person &&
          ((booked && t >= r.scheduledFor.getTime() - HOUR_MS && t <= end.getTime()) ||
            (r.status === "no_show" && t <= end.getTime() + 24 * HOUR_MS)),
        canNoShow: person && booked && t >= r.scheduledFor.getTime() + s.reservationNoShowGraceMinutes * 60_000,
        canCancel: ["pending_payment", "confirmed", "pending"].includes(r.status),
        cancelNeedsRefundMethod: booked && r.depositStatus === "paid" && r.depositAmount > 0 && !r.depositIsTest,
        canMarkRefund: r.refundStatus === "pending" && r.depositStatus === "refunding",
      };
    }),
    paymentRefunds: (filter === "refunds" ? payRefunds : []).map((p) => ({
      id: p.id,
      reservationId: p.reservationId,
      code: p.reservation.code,
      customerName: p.reservation.customerName,
      customerPhone: p.reservation.customerPhone,
      amount: p.amount,
      isTest: p.provider === "mock",
      createdAtLabel: formatInstant(p.createdAt),
      paidAtLabel: p.paidAt ? formatInstant(p.paidAt) : null,
    })),
    pendingRefundCount: resRefundCount + payRefunds.length,
  };
}

export interface StaffDeviceSlots {
  id: string;
  name: string;
  label: string;
  color: string;
  maxPlayers: number;
  slots: SlotView[];
}

// Manual-booking modal: every active device's slots for a bookable date (no lead time).
export async function getStaffAvailabilityCore(
  date?: string | null,
  now: Date = new Date(),
): Promise<{ date: string; dates: BookableDate[]; maxHours: number; devices: StaffDeviceSlots[]; games: { id: string; title: string }[] }> {
  const s = await getSettings();
  await syncReservationStatuses(prisma, now);
  const dates = bookableDates(now, s);
  const d = date && dates.some((x) => x.date === date) ? date : dates[0].date;
  const devices = await prisma.device.findMany({
    where: { active: true, status: { not: "out_of_service" } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  const busy = await loadBusy(prisma, devices.map((x) => x.id), [d], s);
  const games = await prisma.game.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
    select: { id: true, title: true },
  });
  return {
    date: d,
    dates,
    maxHours: 12,
    devices: devices.map((x) => ({
      id: x.id,
      name: x.name,
      label: x.label,
      color: x.color,
      maxPlayers: x.maxPlayers,
      slots: slotViews(x.id, d, s, busy, now, 0),
    })),
    games,
  };
}

export interface ManualReservationInput {
  deviceId: string;
  startsAt: string; // a SlotView.startsAt
  hours: number;
  players: number;
  gameId?: string | null;
  block?: boolean;   // "مسدود کردن زمان": no customer, source "block"
  note?: string;
  customerId?: string | null;    // existing customer…
  customerPhone?: string;        // …or phone + name (found or created)
  customerName?: string;
}

export async function createManualReservationCore(
  actorId: string,
  input: ManualReservationInput,
  now: Date = new Date(),
): Promise<{ ok: true; reservationId: string; code: string } | Fail> {
  const s = await getSettings();
  const block = !!input.block;
  const p = await prepareBooking(
    prisma,
    { deviceId: input.deviceId, gameId: input.gameId || null, startsAt: input.startsAt, hours: input.hours, players: input.players },
    s,
    now,
    "staff",
    { needPrice: !block },
  );
  if (!p.ok) return p;
  const b = p.b;
  if (b.hours > 12) return fail("حداکثر ۱۲ ساعت در هر رزرو");

  let customer: { id: string; fullName: string; phone: string | null } | null = null;
  if (!block) {
    if (input.customerId) {
      customer = await prisma.customer.findUnique({ where: { id: input.customerId }, select: { id: true, fullName: true, phone: true } });
      if (!customer) return fail("مشتری پیدا نشد");
    } else {
      const phone = normalizeIranMobile(String(input.customerPhone ?? ""));
      const name = String(input.customerName ?? "").trim();
      if (!phone) return fail("شماره موبایل معتبر نیست");
      customer = await findCustomerByPhone(phone);
      if (!customer) {
        if (name.length < 2 || name.length > 60) return fail("نام مشتری باید بین ۲ تا ۶۰ حرف باشد");
        try {
          customer = await prisma.customer.create({ data: { fullName: name, phone }, select: { id: true, fullName: true, phone: true } });
        } catch (e) {
          if (uniqueTarget(e) === null) throw e;
          customer = await findCustomerByPhone(phone);
          if (!customer) return fail("ثبت مشتری ناموفق بود");
        }
      }
    }
  }

  const note = String(input.note ?? "").trim().slice(0, 300) || null;
  const res = await insertReservation(
    {
      deviceId: b.device.id,
      customerId: customer?.id ?? null,
      customerName: customer?.fullName ?? null,
      customerPhone: customer?.phone ?? null,
      scheduledFor: b.start,
      durationMinutes: b.hours * 60,
      endsAt: b.end,
      businessDate: b.businessDate,
      source: block ? "block" : "staff",
      gameId: b.game?.id ?? null,
      numberOfPlayers: b.players,
      estimatedAmount: b.estimatedAmount,
      pricingSnapshot: block
        ? null
        : JSON.stringify({
            tariffId: b.tariff?.id ?? null,
            tariffName: b.tariff?.name ?? null,
            hours: b.hours,
            players: b.players,
            breakdown: b.breakdown,
            total: b.estimatedAmount,
          }),
      status: "confirmed",
      confirmedAt: now,
      depositStatus: "none",
      cancelDeadlineHours: s.reservationCancelDeadlineHours,
      cancelPenaltyPercent: s.reservationCancelPenaltyPercent,
      staffNote: note,
    },
    b.slots,
    null,
    { userId: actorId, action: block ? "reservation.block" : "reservation.manual_create", details: { deviceId: b.device.id, hours: b.hours } },
  );
  return res.ok ? { ok: true, reservationId: res.id, code: res.code } : res;
}

export async function searchCustomersCore(q: string): Promise<{ id: string; fullName: string; phone: string | null }[]> {
  const term = String(q ?? "").trim().slice(0, 40);
  if (term.length < 2) return [];
  const digits = toLatinDigits(term).replace(/[\s-]/g, "");
  return prisma.customer.findMany({
    where: {
      OR: [
        { fullName: { contains: term } },
        ...(/^\+?\d{3,}$/.test(digits) ? [{ phone: { contains: digits.replace(/^\+?98/, "").replace(/^0/, "") } }] : []),
      ],
    },
    select: { id: true, fullName: true, phone: true },
    orderBy: { fullName: "asc" },
    take: 8,
  });
}
