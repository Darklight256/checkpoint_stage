// Client-side session-total ESTIMATE, used only to pre-fill the payment amount so
// the worker isn't typing blind (and so "نقدی = paid in full" lands on a sensible
// number offline). It mirrors the server's flat/tiered hourly + billing-unit
// rounding + category multiplier + minimum charge, but intentionally omits the
// time-of-day surcharge and menu items — the SERVER recomputes the authoritative
// total when the session_end syncs, so this only needs to be close.

export interface EstimateTariff {
  hourlyRate: number;
  pricingMode?: string; // "flat" | "tiered"
  perPersonRates?: number[] | string;
  minimumCharge?: number;
  billingUnit?: number; // minutes
  roundingRule?: string; // "up" | "down" | "nearest"
  extraPersonRate?: number;
  categoryRates?: Record<string, number> | string;
}

function asArray(v: unknown): number[] {
  if (Array.isArray(v)) return v.map(Number).filter((n) => Number.isFinite(n));
  if (typeof v === "string") {
    try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(Number).filter((n) => Number.isFinite(n)) : []; } catch { return []; }
  }
  return [];
}
function asRecord(v: unknown): Record<string, number> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, number>;
  if (typeof v === "string") {
    try { const o = JSON.parse(v); return o && typeof o === "object" ? o : {}; } catch { return {}; }
  }
  return {};
}

function applyRounding(minutes: number, unit: number, rule: string): number {
  if (unit <= 0) return Math.max(0, Math.round(minutes));
  const ratio = minutes / unit;
  const units = rule === "down" ? Math.floor(ratio) : rule === "nearest" ? Math.round(ratio) : Math.ceil(ratio);
  return Math.max(0, units * unit);
}
function tieredRateFor(person: number, rates: number[]): number {
  if (!rates.length) return 0;
  return rates[Math.min(person - 1, rates.length - 1)];
}

export function estimateSessionTotal(args: {
  startedAt: string | number | Date;
  now?: Date;
  numberOfPlayers: number;
  deviceCategory?: string;
  tariff: EstimateTariff;
  pausedMinutes?: number;
}): number {
  const start = new Date(args.startedAt).getTime();
  const now = (args.now ?? new Date()).getTime();
  const players = Math.max(1, Math.round(args.numberOfPlayers || 1));
  const t = args.tariff;

  const grossMinutes = Math.max(0, Math.floor((now - start) / 60000));
  const activeMinutes = Math.max(0, grossMinutes - Math.max(0, args.pausedMinutes ?? 0));
  // Mirror the server: any started session bills at least 1 hour (per-person rates).
  const billedMinutes = Math.max(applyRounding(activeMinutes, t.billingUnit ?? 15, t.roundingRule ?? "up"), 60);
  const hours = billedMinutes / 60;

  const categoryMul = asRecord(t.categoryRates)[args.deviceCategory ?? ""] ?? 1;
  const perPerson = asArray(t.perPersonRates);

  let deviceCost: number;
  if (t.pricingMode === "tiered" && perPerson.length > 0) {
    deviceCost = 0;
    for (let p = 1; p <= players; p++) deviceCost += hours * tieredRateFor(p, perPerson) * categoryMul;
  } else {
    deviceCost = hours * (t.hourlyRate || 0) * categoryMul;
    deviceCost += hours * (t.extraPersonRate ?? 0) * Math.max(0, players - 1);
  }

  return Math.round(Math.max(t.minimumCharge ?? 0, deviceCost));
}
