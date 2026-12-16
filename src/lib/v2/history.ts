import { DB, Actor, role } from "./core";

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
          startedAt: true,
          numberOfPlayers: true,
          _count: { select: { players: true } },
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
      start: i.session.startedAt,
      playerCount: i.session._count.players,
      expected: i.session.numberOfPlayers,
      open:
        ["unpaid", "partial"].includes(i.status) &&
        !i.session.reservation?.depositIsTest,
      remaining: Math.max(0, i.totalAmount - i.paidAmount - i.depositApplied),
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

// Read only. An unpaid invoice is not proof of a debt by a specific player.
export async function databaseReview(db: DB, a: Actor) {
  role(a, "manager");
  const report = await reconciliation(db, {
    gte: new Date(0),
    lt: new Date("9999-12-31"),
  });
  const verified = report.bills.filter((x) => x.verified);
  const unpaid = report.bills.filter((x) => x.open);
  const mismatched = report.bills.filter((x) => x.playerCount !== x.expected);
  const starts = report.bills
    .map((x) => x.start)
    .sort((a, b) => a.getTime() - b.getTime());
  return {
    count: report.bills.length,
    verified: verified.length,
    paid: report.revenue,
    unpaid,
    remaining: unpaid.reduce((s, x) => s + x.remaining, 0),
    other: report.bills.filter((x) => !x.open && !x.verified),
    mismatched,
    start: starts[0],
    end: starts.at(-1),
    expenses: report.costs.length,
    customers: await db.customer.count(),
    stations: await db.device.count({ where: { active: true } }),
  };
}
