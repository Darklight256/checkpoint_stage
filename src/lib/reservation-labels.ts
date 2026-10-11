// Persian labels + badge classes for reservation states. Pure & client-safe.

export interface StateLabel {
  label: string;
  badge: string; // badge-success | badge-warning | badge-danger | badge-info | badge-muted
}

const STATUS: Record<string, StateLabel> = {
  pending_payment: { label: "در انتظار پرداخت", badge: "badge-warning" },
  confirmed: { label: "تأیید شده", badge: "badge-success" },
  pending: { label: "تأیید شده", badge: "badge-success" }, // legacy staff value
  started: { label: "در حال بازی", badge: "badge-info" },
  completed: { label: "انجام شده", badge: "badge-muted" },
  canceled: { label: "لغو شده", badge: "badge-danger" },
  expired: { label: "منقضی شده", badge: "badge-muted" },
  no_show: { label: "عدم حضور", badge: "badge-danger" },
};

const DEPOSIT: Record<string, StateLabel> = {
  none: { label: "بدون بیعانه", badge: "badge-muted" },
  pending: { label: "در انتظار پرداخت", badge: "badge-warning" },
  paid: { label: "پرداخت شده", badge: "badge-success" },
  applied: { label: "به کیف پول منتقل شد", badge: "badge-info" },
  forfeited: { label: "سوخت شد", badge: "badge-danger" },
  refunding: { label: "در حال عودت", badge: "badge-warning" },
  refunded: { label: "عودت شد", badge: "badge-muted" },
};

const PAYMENT: Record<string, StateLabel> = {
  pending: { label: "در انتظار پرداخت", badge: "badge-warning" },
  completed: { label: "موفق", badge: "badge-success" },
  failed: { label: "ناموفق", badge: "badge-danger" },
  canceled: { label: "لغو شده", badge: "badge-muted" },
  refund_pending: { label: "در انتظار عودت", badge: "badge-warning" },
  refunded: { label: "عودت شد", badge: "badge-muted" },
};

const REFUND_STATUS: Record<string, StateLabel> = {
  none: { label: "—", badge: "badge-muted" },
  pending: { label: "در انتظار عودت", badge: "badge-warning" },
  completed: { label: "عودت انجام شد", badge: "badge-success" },
};

const unknown = (v: string): StateLabel => ({ label: v, badge: "badge-muted" });

export const reservationStatusLabel = (s: string): StateLabel => STATUS[s] ?? unknown(s);
// A test (mock) deposit is applied on paper only — the wallet is never credited (§10.2).
export const depositStatusLabel = (s: string, isTest = false): StateLabel =>
  isTest && s === "applied" ? { label: "اعمال شد (آزمایشی)", badge: "badge-info" } : (DEPOSIT[s] ?? unknown(s));
export const paymentStatusLabel = (s: string): StateLabel => PAYMENT[s] ?? unknown(s);
export const refundStatusLabel = (s: string): StateLabel => REFUND_STATUS[s] ?? unknown(s);

export function refundMethodLabel(m: string | null | undefined): string {
  if (m === "wallet") return "کیف پول";
  if (m === "card") return "واریز به کارت / شبا";
  return "—";
}

export function reservationSourceLabel(s: string): string {
  if (s === "online") return "آنلاین";
  if (s === "block") return "مسدود";
  return "حضوری / تلفنی";
}

// Mock-gateway deposits/payments move no real money (§10.2).
export const TEST_PAYMENT: StateLabel = { label: "پرداخت آزمایشی", badge: "badge-warning" };
export const testPaymentBadge = (isTest: boolean): StateLabel | null => (isTest ? TEST_PAYMENT : null);
