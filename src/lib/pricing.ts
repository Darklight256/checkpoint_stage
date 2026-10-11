// ─────────────────────────────────────────────────────────────
// PRICING ENGINE
// Pure functions. No DB access. Deterministic & testable.
// ─────────────────────────────────────────────────────────────

export type RoundingRule = "up" | "down" | "nearest";

// Any started session is billed for at least this many minutes (a "minimum 1 hour"
// policy), so per-person/tiered rates always apply even to a just-started session.
export const MIN_BILLABLE_MINUTES = 60;

export interface TimeRule {
  name: string;
  daysOfWeek: number[]; // 0=Saturday ... 6=Friday (Persian week)
  startTime: string;    // "HH:MM"
  endTime: string;      // "HH:MM"  (may wrap past midnight, e.g. 22:00 → 02:00)
  multiplier: number;
}

export type PricingMode = "flat" | "tiered";

export interface PauseInterval {
  start: Date;
  end: Date;
}

export interface PricingInput {
  startedAt: Date;
  endedAt: Date;
  pausedMinutes?: number;
  numberOfPlayers?: number;
  deviceCategory?: string;
  hourlyRate: number;
  minimumCharge?: number;
  billingUnit?: number;       // minutes
  roundingRule?: RoundingRule;
  extraPersonRate?: number;   // per extra player per hour (flat mode)
  // Tiered per-person pricing: [120000, 100000, 80000] →
  // person 1 = 120k/h, person 2 = 100k/h, extra persons = last entry (80k/h)
  pricingMode?: PricingMode;
  perPersonRates?: number[];
  // Worker override of billed minutes — when set, skips automatic rounding.
  manualBilledMinutes?: number | null;
  timeRules?: TimeRule[];
  // Paused intervals — excluded from the time-of-day multiplier sampling.
  pauseIntervals?: PauseInterval[];
  categoryRates?: Record<string, number>; // multiplier per category
  discountAmount?: number;
}

export interface BreakdownItem {
  label: string;
  minutes?: number;
  rate?: number;
  amount: number;
}

export interface PricingResult {
  durationMinutes: number;       // active time after pauses
  billedMinutes: number;          // after rounding to billing unit (or manual override)
  autoBilledMinutes: number;      // what rounding would produce (ignoring override)
  isManualMinutes: boolean;       // true when a manual override was applied
  baseAmount: number;
  extraPlayersAmount: number;
  multiplierAmount: number;       // additional from time-of-day rules
  subtotal: number;               // before discount, before minimum
  discount: number;
  total: number;                  // final
  breakdown: BreakdownItem[];
  appliedRules: string[];
}

// Resolve the hourly rate for the i-th person (1-based) in tiered mode.
// Persons beyond the list reuse the last entry.
function tieredRateFor(person: number, rates: number[]): number {
  if (rates.length === 0) return 0;
  return rates[Math.min(person - 1, rates.length - 1)];
}

// Convert "HH:MM" string to total minutes from midnight
function hhmmToMinutes(s: string): number {
  const [h, m] = s.split(":").map((x) => parseInt(x, 10));
  return h * 60 + m;
}

// Persian-week day-of-week: 0 = Saturday … 6 = Friday
function persianDayOfWeek(d: Date): number {
  return (d.getDay() + 1) % 7;
}

// Apply rounding based on billing unit
function applyRounding(minutes: number, unit: number, rule: RoundingRule): number {
  if (unit <= 0) return Math.max(0, Math.round(minutes));
  const ratio = minutes / unit;
  let units: number;
  if (rule === "up") units = Math.ceil(ratio);
  else if (rule === "down") units = Math.floor(ratio);
  else units = Math.round(ratio);
  return Math.max(0, units * unit);
}

// Check if a given moment falls inside a time rule.
// Handles ranges that cross midnight (e.g. 22:00 → 02:00).
function timeRuleApplies(rule: TimeRule, instant: Date): boolean {
  const day = persianDayOfWeek(instant);
  if (!rule.daysOfWeek.includes(day)) {
    // For ranges crossing midnight, also check the previous day
    const prevDay = (day + 6) % 7;
    if (!rule.daysOfWeek.includes(prevDay)) return false;
  }
  const minOfDay = instant.getHours() * 60 + instant.getMinutes();
  const start = hhmmToMinutes(rule.startTime);
  const end = hhmmToMinutes(rule.endTime);
  if (start <= end) {
    return minOfDay >= start && minOfDay < end;
  }
  // Crosses midnight
  return minOfDay >= start || minOfDay < end;
}

// Compute weighted average multiplier across the *active* (non-paused) minutes.
// We sample minute-by-minute and skip minutes that fall inside a pause, so a
// peak-hour surcharge is never applied to time the customer was paused.
function averageTimeMultiplier(
  start: Date,
  end: Date,
  rules: TimeRule[],
  pauseIntervals: PauseInterval[] = [],
): { avg: number; applied: Set<string> } {
  if (rules.length === 0) return { avg: 1, applied: new Set() };

  const totalMs = end.getTime() - start.getTime();
  if (totalMs <= 0) return { avg: 1, applied: new Set() };

  const stepMs = 60_000; // 1-minute samples
  let sum = 0;
  let count = 0;
  const applied = new Set<string>();

  const inPause = (t: number) =>
    pauseIntervals.some((p) => t >= p.start.getTime() && t < p.end.getTime());

  for (let t = start.getTime(); t < end.getTime(); t += stepMs) {
    if (inPause(t)) continue; // active minutes only
    const instant = new Date(t);
    let multiplier = 1;
    for (const rule of rules) {
      if (timeRuleApplies(rule, instant)) {
        multiplier = Math.max(multiplier, rule.multiplier);
        applied.add(rule.name);
      }
    }
    sum += multiplier;
    count++;
  }

  return { avg: count > 0 ? sum / count : 1, applied };
}

export function calculatePrice(input: PricingInput): PricingResult {
  const {
    startedAt,
    endedAt,
    pausedMinutes = 0,
    numberOfPlayers = 1,
    deviceCategory = "normal",
    hourlyRate,
    minimumCharge = 0,
    billingUnit = 15,
    roundingRule = "up",
    extraPersonRate = 0,
    pricingMode = "flat",
    perPersonRates = [],
    manualBilledMinutes = null,
    timeRules = [],
    pauseIntervals = [],
    categoryRates = {},
    discountAmount = 0,
  } = input;

  const players = Math.max(1, numberOfPlayers);
  const totalMs = endedAt.getTime() - startedAt.getTime();
  const grossMinutes = Math.max(0, Math.floor(totalMs / 60000));
  const activeMinutes = Math.max(0, grossMinutes - Math.max(0, pausedMinutes));
  // Minimum billable time: any started session bills at least 1 hour, charged at
  // the (per-person/tiered) rates — so e.g. 4 players is never less than the
  // per-person hour total. Longer sessions bill their actual rounded time.
  const autoBilledMinutes = Math.max(
    applyRounding(activeMinutes, billingUnit, roundingRule),
    MIN_BILLABLE_MINUTES,
  );
  const hasManual =
    manualBilledMinutes != null &&
    Number.isFinite(manualBilledMinutes) &&
    manualBilledMinutes >= 0;
  const billedMinutes = hasManual
    ? Math.round(manualBilledMinutes as number)
    : autoBilledMinutes;
  const hours = billedMinutes / 60;

  // Category multiplier (e.g. vip: 1.2)
  const categoryMul = categoryRates[deviceCategory] ?? 1;

  // Time-based multiplier (weighted average over active minutes only)
  const { avg: timeMul, applied } = averageTimeMultiplier(
    startedAt,
    endedAt,
    timeRules,
    pauseIntervals,
  );

  const breakdown: BreakdownItem[] = [];
  const useTiered = pricingMode === "tiered" && perPersonRates.length > 0;

  let baseAmount = 0;          // device cost for all players before time multiplier
  let extraPlayersAmount = 0;  // (flat mode) cost attributed to extra players

  if (useTiered) {
    // Per-person tiered rates — each player billed at their own hourly rate.
    for (let p = 1; p <= players; p++) {
      const personRate = tieredRateFor(p, perPersonRates) * categoryMul;
      const amt = hours * personRate;
      baseAmount += amt;
      breakdown.push({
        label:
          players === 1
            ? `زمان بازی (${formatMinutes(billedMinutes)})`
            : `نفر ${toFa(p)} (${formatMinutes(billedMinutes)})`,
        minutes: billedMinutes,
        rate: personRate,
        amount: amt,
      });
    }
  } else {
    // Flat mode — single hourly rate + extra-person surcharge.
    const effectiveHourlyRate = hourlyRate * categoryMul;
    baseAmount = hours * effectiveHourlyRate;
    breakdown.push({
      label: `زمان بازی (${formatMinutes(billedMinutes)})`,
      minutes: billedMinutes,
      rate: effectiveHourlyRate,
      amount: baseAmount,
    });
    const extra = Math.max(0, players - 1);
    extraPlayersAmount = hours * extraPersonRate * extra;
    if (extra > 0 && extraPlayersAmount > 0) {
      breakdown.push({
        label: `هزینه ${toFa(extra)} نفر اضافه`,
        rate: extraPersonRate,
        amount: extraPlayersAmount,
      });
    }
  }

  const deviceCost = baseAmount + extraPlayersAmount;
  const multipliedAmount = deviceCost * timeMul;
  const multiplierAmount = multipliedAmount - deviceCost;

  if (multiplierAmount > 0.5) {
    breakdown.push({
      label: `اضافه‌بهای ساعات (${[...applied].join("، ") || "ساعات شلوغ"})`,
      amount: multiplierAmount,
    });
  }

  const subtotal = multipliedAmount;
  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const total = Math.max(minimumCharge, afterDiscount);

  if (discountAmount > 0) {
    breakdown.push({ label: "تخفیف", amount: -Math.min(discountAmount, subtotal) });
  }
  if (afterDiscount < minimumCharge) {
    breakdown.push({
      label: `حداقل هزینه`,
      amount: minimumCharge - afterDiscount,
    });
  }

  return {
    durationMinutes: activeMinutes,
    billedMinutes,
    autoBilledMinutes,
    isManualMinutes: hasManual && billedMinutes !== autoBilledMinutes,
    baseAmount,
    extraPlayersAmount,
    multiplierAmount,
    subtotal,
    discount: Math.min(discountAmount, subtotal),
    total: Math.round(total),
    breakdown,
    appliedRules: [...applied],
  };
}

function toFa(n: number): string {
  return String(n).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
}

function formatMinutes(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h > 0 && r > 0) return `${h} ساعت و ${r} دقیقه`;
  if (h > 0) return `${h} ساعت`;
  return `${r} دقیقه`;
}

// ─────────────────────────────────────────────────────────────
// SPLIT PAYMENT
// ─────────────────────────────────────────────────────────────

export interface SplitInput {
  total: number;
  type: "equal" | "percentage" | "manual";
  parts: { id: string; percent?: number; amount?: number }[];
}

export function calculateSplit(input: SplitInput): { id: string; amount: number }[] {
  const { total, type, parts } = input;
  const safe = Math.max(0, Math.round(total));
  const n = parts.length;

  if (n === 0) return [];

  if (type === "equal") {
    const each = Math.floor(safe / n);
    const remainder = safe - each * n;
    return parts.map((p, i) => ({
      id: p.id,
      amount: each + (i < remainder ? 1 : 0),
    }));
  }
  if (type === "percentage") {
    const sumPct = parts.reduce((acc, p) => acc + (p.percent ?? 0), 0) || 1;
    const raw = parts.map((p) => ((p.percent ?? 0) / sumPct) * safe);
    const rounded = raw.map((v) => Math.round(v));
    const diff = safe - rounded.reduce((a, b) => a + b, 0);
    if (rounded.length > 0) rounded[0] += diff;
    return parts.map((p, i) => ({ id: p.id, amount: rounded[i] }));
  }
  // manual
  return parts.map((p) => ({ id: p.id, amount: Math.round(p.amount ?? 0) }));
}
