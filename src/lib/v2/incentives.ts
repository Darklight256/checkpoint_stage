import {
  DB,
  check,
  num,
  ratio,
  day,
  period,
  local,
  policy,
  add,
  data,
  get,
  str,
  Input,
  post,
  Actor,
  role,
  revise,
} from "./core";
import { priceSession } from "../session-pricing";
import { settledLegacy } from "./history";
import { capacity } from "./growth";

export const sideRates = [
  1000, 500, 200, 15000, 10000, 500000, 500000, 500000, 500000,
];
export function sideBonus(metrics: number[], rates: number[], cap: number) {
  const rows = metrics.map((n, i) =>
    i < 3 ? ratio(Math.max(0, n), rates[i]) : num(n, 0) * rates[i],
  );
  return {
    rows,
    amount: Math.min(
      cap,
      rows.reduce((s, n) => s + n, 0),
    ),
  };
}
// Reprice complete periods at today's tariff definitions. No extrapolation across missing months.
export async function baselineDraft(db: DB, owner: string, when: Date) {
  const target = period(when),
    current = period(),
    cfg = await policy(db),
    months = [];
  const devices = await db.device.findMany({ where: { active: true } });
  const counts = async (start: Date, end: Date) => {
    const exclusions = await db.document.findMany({
      where: {
        kind: { in: ["holiday", "outage"] },
        at: { lt: end },
        until: { gt: start },
      },
    });
    const open: [number, number][] = [];
    for (let d = local(start); +d < +end; d = d.plus({ days: 1 }))
      open.push([+d.plus({ hours: cfg.open }), +d.plus({ hours: cfg.close })]);
    return devices.reduce(
      (s, x) =>
        s +
        capacity(
          open,
          exclusions
            .filter((e) => e.kind === "holiday" || e.owner === x.id)
            .map((e) => [+e.at, +e.until!]),
          [],
          0,
        ).available,
      0,
    );
  };
  const targetHours = await counts(target.start, target.end);
  let before = current.start;
  for (let i = 0; i < 3; i++) {
    const m = period(new Date(+before - 1));
    before = m.start;
    const hours = await counts(m.start, m.end);
    const sessions = await db.session.findMany({
      where: {
        createdById: owner,
        status: "ended",
        endedAt: { gte: m.start, lt: m.end },
        invoice: { status: "paid" },
      },
      include: {
        tariff: true,
        device: true,
        pauses: true,
        invoice: {
          include: { payments: { select: { status: true, amount: true } } },
        },
        reservation: true,
      },
    });
    let revenue = 0,
      excluded = 0;
    const versions = new Set<string>();
    for (const s of sessions) {
      const inv = s.invoice!,
        sale = await get(db, "sale:" + inv.id),
        d = sale
          ? data(sale)
          : settledLegacy(inv) &&
              Number.isSafeInteger(s.menuTotal) &&
              inv.totalAmount > s.menuTotal
            ? { net: inv.totalAmount - s.menuTotal, refunded: 0, promo: 0 }
            : {};
      if (
        s.reservation?.depositIsTest ||
        !s.tariff.active ||
        !d.net ||
        d.refunded >= d.net ||
        !s.durationMinutes
      ) {
        excluded++;
        continue;
      }
      const currentPrice = priceSession({
        ...s,
        deviceCategory: s.device.category,
        now: s.endedAt!,
        discountAmount: s.discountAmount,
      }).total;
      versions.add(s.tariffId + ":" + s.tariff.updatedAt.toISOString());
      revenue += ratio(
        currentPrice,
        d.net - d.refunded,
        d.net + (d.promo || 0),
      );
    }
    const normalized =
      hours && revenue
        ? ratio(revenue, Math.round(targetHours * 60), Math.round(hours * 60))
        : null;
    months.push({
      key: m.key,
      hours,
      revenue,
      normalized,
      excluded,
      versions: [...versions],
      samples: sessions.length - excluded,
    });
  }
  return {
    target: target.key,
    targetHours,
    months,
    amount: months.every((m) => m.normalized)
      ? ratio(
          months.reduce((s, m) => s + m.normalized!, 0),
          1,
          3,
        )
      : null,
  };
}
export async function incentiveMetrics(db: DB, owner: string, when: Date) {
  const m = period(when),
    at = { gte: m.start, lt: m.end },
    cfg = await policy(db, m.start);
  const sales = (
    await db.document.findMany({ where: { kind: "sale", at } })
  ).filter((d) => data(d).worker === owner);
  const salesIds = sales.map((d) => d.id.slice(5));
  const visits = await db.saleShare.findMany({
    where: { invoice: { in: salesIds }, net: { gt: 0 } },
  });
  const customers = [...new Set(visits.map((v) => v.member))];
  let returned = 0;
  for (const member of customers) {
    const first = await db.saleShare.findMany({
      where: { member, net: { gt: 0 } },
      orderBy: { at: "asc" },
      take: 2,
    });
    if (
      first.length === 2 &&
      salesIds.includes(first[1].invoice) &&
      data(await get(db, "sale:" + first[0].invoice)).worker === owner
    )
      returned++;
  }
  const buffet = sales.reduce(
    (s, x) =>
      s +
      (data(x).cogs != null ? Math.max(0, data(x).buffet - data(x).cogs) : 0),
    0,
  );
  const records = await db.document.findMany({
    where: {
      owner,
      at,
      kind: { in: ["winback", "shift", "eventProfit", "subscription"] },
    },
  });
  const shifts = records.filter(
    (r) => r.kind === "shift" && data(r).kind === "close",
  );
  const feedback = await db.document.findMany({
    where: { kind: "feedback", owner: { in: customers }, at },
    distinct: ["owner"],
  });
  const metrics = [
    buffet,
    records
      .filter((x) => x.kind === "eventProfit")
      .reduce((s, x) => s + data(x).profit, 0),
    records
      .filter((x) => x.kind === "subscription")
      .reduce((s, x) => s + data(x).amount, 0),
    returned,
    records.filter((x) => x.kind === "winback").length,
    Number(
      sales.length > 0 &&
        new Set(visits.map((x) => x.invoice)).size / sales.length > 0.9,
    ),
    Number(
      feedback.length >= 30 &&
        feedback.reduce((s, f) => s + data(f).score, 0) / feedback.length > 4.7,
    ),
    Number(shifts.length > 0 && shifts.every((s) => data(s).difference === 0)),
    Number(shifts.length > 0 && shifts.every((s) => data(s).checked)),
  ];
  return {
    ...sideBonus(metrics, cfg.side, cfg.sideCap),
    metrics,
    policy: cfg.id,
  };
}
export async function employment(db: DB, a: Actor, action: string, p: Input) {
  role(a, "manager");
  const owner = str(p.owner);
  check(
    (await db.user.count({
      where: { id: owner, active: true, role: "worker" },
    })) && owner !== a.id,
    "کارمند نامعتبر",
  );
  if (action === "attributeSubscription") {
    const member = str(p.member);
    const first = await db.document.findFirst({
      where: { kind: "ticket", owner: member },
      orderBy: [{ at: "asc" }, { id: "asc" }],
    });
    check(first && first.state !== "void", "اشتراک نخست یافت نشد");
    const month = period(first.at);
    check(
      !(await get(db, "close:" + owner + ":" + month.key)),
      "دوره بسته است",
      409,
    );
    const amount = num(data(first).price, 1);
    check(
      await db.journalEntry.count({
        where: { source: first.id, action: "wallet" },
      }),
      "پرداخت اشتراک ثبت نشده است",
    );
    return add(
      db,
      "subscription",
      owner,
      { amount, ticket: first.id, actor: a.id, reason: str(p.reason) },
      "subscription:" + member,
      first.at,
    );
  }
  if (action === "recover") {
    const d = await get(db, str(p.id));
    check(d?.kind === "recovery" && d.owner === owner && d.state === "active");
    const n = num(p.amount, 1, data(d).amount);
    await post(db, a.id, d.id, "recover:" + d.version, str(p.reason), {
      bank: n,
      ["advance:" + owner]: -n,
    });
    return revise(
      db,
      d,
      p.version,
      n === data(d).amount ? "closed" : "active",
      { ...data(d), amount: data(d).amount - n },
    );
  }
  const at = day(p.date).toJSDate(),
    m = period(at);
  if (action === "draft") return baselineDraft(db, owner, at);
  check(!(await get(db, "close:" + owner + ":" + m.key)), "دوره بسته است", 409);
  if (action === "attendance") {
    return add(
      db,
      "attendance",
      owner,
      { amount: num(p.amount), reason: str(p.reason), actor: a.id },
      undefined,
      at,
    );
  }
  if (action === "rota") {
    const from = num(p.from, 0, 23),
      to = num(p.to, 1, 24);
    check(from < to);
    return add(
      db,
      "rota",
      owner,
      { from, to, actor: a.id },
      owner + ":" + local(at).toISODate(),
      local(at).plus({ hours: from }).toJSDate(),
      local(at).plus({ hours: to }).toJSDate(),
    );
  }
  if (action === "winback") {
    const member = str(p.member);
    check(
      !(await db.job.count({
        where: {
          owner: member,
          kind: "marketing",
          state: "sent",
          sent: { gte: m.start, lt: m.end },
        },
      })),
      "بازگشت خودکار واجد شرایط نیست",
    );
    check(
      await db.saleShare.count({
        where: { member, net: { gt: 0 }, at: { gte: m.start, lt: m.end } },
      }),
      "بازگشت مستند نیست",
    );
    return add(
      db,
      "winback",
      owner,
      { reason: str(p.reason), member },
      "winback:" + m.key + ":" + member,
      at,
    );
  }
  check(action === "eventProfit");
  const revenue = num(p.revenue, 1),
    cost = num(p.cost, 0);
  return add(
    db,
    "eventProfit",
    owner,
    { revenue, cost, profit: revenue - cost, reason: str(p.reason) },
    "event:" + str(p.reference),
    at,
  );
}
