import { DB } from "./core";

// Closed, fully evidenced legacy bills only. Never infer payment from a status alone.
export function settledLegacy(i: {
  totalAmount: number;
  paidAmount: number;
  depositApplied: number;
  status: string;
  payments: { status: string; amount: number }[];
}) {
  return (
    i.status === "paid" &&
    i.totalAmount > 0 &&
    [i.totalAmount, i.paidAmount, i.depositApplied].every(
      (x) => Number.isSafeInteger(x) && x >= 0,
    ) &&
    i.paidAmount + i.depositApplied === i.totalAmount &&
    i.payments.every(
      (x) =>
        x.status !== "refunded" &&
        (x.status !== "completed" ||
          (Number.isSafeInteger(x.amount) && x.amount > 0)),
    ) &&
    i.payments
      .filter((x) => x.status === "completed")
      .reduce((n, x) => n + x.amount, 0) === i.paidAmount
  );
}

export async function reconciliation(db: DB, span: { gte: Date; lt: Date }) {
  const invoices = await db.invoice.findMany({
    where: { createdAt: span },
    select: {
      id: true,
      code: true,
      createdAt: true,
      sessionId: true,
      totalAmount: true,
      paidAmount: true,
      depositApplied: true,
      status: true,
      session: {
        select: {
          status: true,
          reservation: { select: { depositIsTest: true } },
        },
      },
      payments: { select: { status: true, amount: true } },
    },
  });
  const expenses = await db.expense.findMany({
    where: { paidAt: span },
    select: { id: true, paidAt: true, title: true, amount: true },
  });
  const sources = new Set(
    (
      await db.journalEntry.findMany({
        where: { action: { in: ["sale", "manual"] } },
        select: { source: true },
      })
    ).map((r) => r.source),
  );
  const sales = new Set(
    (
      await db.document.findMany({
        where: { kind: "sale" },
        select: { id: true },
      })
    ).map((r) => r.id),
  );
  const bills = invoices
    .filter((i) => !sources.has(i.id) && !sales.has("sale:" + i.id))
    .map((i) => ({
      id: i.id,
      code: i.code,
      at: i.createdAt,
      session: i.sessionId,
      amount: i.totalAmount,
      verified:
        i.session.status === "ended" &&
        !i.session.reservation?.depositIsTest &&
        settledLegacy(i),
    }));
  const costs = expenses
    .filter((e) => !sources.has(e.id))
    .map((e) => ({
      ...e,
      verified: Number.isSafeInteger(e.amount) && e.amount > 0,
    }));
  const total = (rows: { amount: number; verified: boolean }[]) =>
    rows.reduce((s, x) => (x.verified ? s + x.amount : s), 0);
  return {
    bills,
    costs,
    revenue: total(bills),
    expenses: total(costs),
    review: [...bills, ...costs].filter((r) => !r.verified).length,
  };
}
