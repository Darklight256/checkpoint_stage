// Bridges DB rows (Session + Tariff) to the pure pricing engine.
// Pure & importable from both server and client (for live previews).

import {
  calculatePrice,
  type PricingResult,
  type TimeRule,
  type PricingMode,
} from "./pricing";

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  try {
    return JSON.parse(s || "") as T;
  } catch {
    return fallback;
  }
}

export interface PauseLike {
  pausedAt: Date;
  resumedAt: Date | null;
}

export interface TariffLike {
  hourlyRate: number;
  minimumCharge: number;
  billingUnit: number;
  roundingRule: string;
  extraPersonRate: number;
  pricingMode: string;
  perPersonRates: string;
  timeRules: string;
  categoryRates: string;
}

export function computePausedMinutes(pauses: PauseLike[], ref: Date): number {
  const ms = pauses.reduce((acc, p) => {
    const end = p.resumedAt ?? ref;
    return acc + Math.max(0, end.getTime() - p.pausedAt.getTime());
  }, 0);
  return Math.floor(ms / 60000);
}

// Concrete [start, end) pause windows, clamped so an open pause ends at `ref`.
export function pauseWindows(pauses: PauseLike[], ref: Date): { start: Date; end: Date }[] {
  return pauses
    .map((p) => ({ start: p.pausedAt, end: p.resumedAt ?? ref }))
    .filter((w) => w.end.getTime() > w.start.getTime());
}

export interface PriceSessionArgs {
  startedAt: Date;
  status: string;
  numberOfPlayers: number;
  manualMinutes?: number | null;
  pauses: PauseLike[];
  deviceCategory: string;
  tariff: TariffLike;
  now?: Date;
  discountAmount?: number;
  // Explicit live override (e.g. operator/worker preview). `undefined` → use stored manualMinutes.
  manualBilledMinutesOverride?: number | null;
}

export interface PricedSession extends PricingResult {
  pausedMinutes: number;
  endedAt: Date;
}

// Serializable bundle handed to the (client) end-session modal so it can
// recompute the total live as the operator edits the billed minutes / discount.
export interface EndPricingContext {
  startedAt: string;
  endedAt: string;
  pausedMinutes: number;
  numberOfPlayers: number;
  deviceCategory: string;
  hourlyRate: number;
  minimumCharge: number;
  billingUnit: number;
  roundingRule: string;
  extraPersonRate: number;
  pricingMode: string;
  perPersonRates: number[];
  timeRules: TimeRule[];
  pauseWindows: { start: string; end: string }[];
  categoryRates: Record<string, number>;
  autoBilledMinutes: number;
}

export function buildEndContext(args: PriceSessionArgs): EndPricingContext {
  const priced = priceSession({ ...args, manualBilledMinutesOverride: null });
  const windows = pauseWindows(args.pauses, priced.endedAt);
  return {
    startedAt: args.startedAt.toISOString(),
    endedAt: priced.endedAt.toISOString(),
    pausedMinutes: priced.pausedMinutes,
    numberOfPlayers: args.numberOfPlayers,
    deviceCategory: args.deviceCategory,
    hourlyRate: args.tariff.hourlyRate,
    minimumCharge: args.tariff.minimumCharge,
    billingUnit: args.tariff.billingUnit,
    roundingRule: args.tariff.roundingRule,
    extraPersonRate: args.tariff.extraPersonRate,
    pricingMode: args.tariff.pricingMode,
    perPersonRates: parseJson<number[]>(args.tariff.perPersonRates, []),
    timeRules: parseJson<TimeRule[]>(args.tariff.timeRules, []),
    pauseWindows: windows.map((w) => ({ start: w.start.toISOString(), end: w.end.toISOString() })),
    categoryRates: parseJson<Record<string, number>>(args.tariff.categoryRates, {}),
    autoBilledMinutes: priced.autoBilledMinutes,
  };
}

export function priceSession(args: PriceSessionArgs): PricedSession {
  const now = args.now ?? new Date();
  const openPause = args.pauses.find((p) => !p.resumedAt);
  const endedAt = args.status === "paused" ? openPause?.pausedAt ?? now : now;
  const pausedMinutes = computePausedMinutes(args.pauses, endedAt);
  const manual =
    args.manualBilledMinutesOverride !== undefined
      ? args.manualBilledMinutesOverride
      : args.manualMinutes ?? null;

  const res = calculatePrice({
    startedAt: args.startedAt,
    endedAt,
    pausedMinutes,
    numberOfPlayers: args.numberOfPlayers,
    deviceCategory: args.deviceCategory,
    hourlyRate: args.tariff.hourlyRate,
    minimumCharge: args.tariff.minimumCharge,
    billingUnit: args.tariff.billingUnit,
    roundingRule: args.tariff.roundingRule as "up" | "down" | "nearest",
    extraPersonRate: args.tariff.extraPersonRate,
    pricingMode: args.tariff.pricingMode as PricingMode,
    perPersonRates: parseJson<number[]>(args.tariff.perPersonRates, []),
    manualBilledMinutes: manual,
    timeRules: parseJson<TimeRule[]>(args.tariff.timeRules, []),
    pauseIntervals: pauseWindows(args.pauses, endedAt),
    categoryRates: parseJson<Record<string, number>>(args.tariff.categoryRates, {}),
    discountAmount: args.discountAmount ?? 0,
  });

  return { ...res, pausedMinutes, endedAt };
}
