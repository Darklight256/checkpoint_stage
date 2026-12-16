import {
  Actor,
  DB,
  Input,
  post,
  add,
  check,
  data,
  day,
  get,
  local,
  num,
  period,
  role,
  str,
  policy,
  digest,
  revise,
  balance,
  notify,
} from "./core";
import { range } from "./period";
import { Document } from "@prisma/client";
type Interval = [number, number];
export function union(input: Interval[]) {
  const result: Interval[] = [];
  for (const [a, b] of [...input].sort((a, b) => a[0] - b[0])) {
    if (a >= b) continue;
    const last = result[result.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else result.push([a, b]);
  }
  return result;
}
function exclude(intervals: Interval[], blocks: Interval[]) {
  let left = union(intervals);
  for (const [a, b] of union(blocks))
    left = left
      .flatMap(([l, r]): Interval[] =>
        r <= a || b <= l
          ? [[l, r]]
          : [
              [l, Math.max(a, l)],
              [Math.min(b, r), r],
            ],
      )
      .filter(([l, r]) => r > l);
  return left;
}
const hours = (parts: Interval[]) =>
  parts.reduce((s, [x, y]) => s + y - x, 0) / 3600000;
export function capacity(
  open: Interval[],
  blocked: Interval[],
  play: { interval: Interval; pauses: Interval[] }[],
  revenue: number,
) {
  const avail = exclude(open, blocked),
    sessions = union(play.flatMap((s) => exclude([s.interval], s.pauses)));
  const used = hours(
    avail.flatMap(([a, b]) =>
      sessions
        .map(([l, r]): Interval => [Math.max(l, a), Math.min(r, b)])
        .filter(([x, y]) => y > x),
    ),
  );
  const available = hours(avail);
  return {
    available,
    used,
    occupancy: available ? used / available : null,
    perHour: available ? revenue / available : null,
    perUsed: used ? revenue / used : null,
  };
}
export async function operations(db: DB, p: Input) {
  const { gte, lt } = range(p),
    end = new Date(Math.min(+lt, Date.now())),
    at = { gte, lt: end };
  const devices = await db.device.findMany({ where: { active: true } });
  const sessions = await db.session.findMany({
    where: {
      status: { not: "canceled" },
      startedAt: { lt: end },
      OR: [{ endedAt: null }, { endedAt: { gt: gte } }],
    },
    include: { pauses: true },
  });
  const reservations = await db.reservation.findMany({
    where: { scheduledFor: at },
  });
  const blocks = await db.document.findMany({
    where: {
      kind: { in: ["outage", "holiday"] },
      at: { lt: end },
      until: { gt: gte },
    },
  });
  const sales = -(await balance(db, "sales:game", at));
  const heat: Record<
    string,
    { used: number; available: number; count: number }
  > = {};
  let available = 0,
    used = 0,
    billed = 0;
  for (const s of sessions)
    if (s.endedAt && s.endedAt <= end && s.endedAt > gte)
      billed += s.billedMinutes;
  for (let d = local(gte); +d < +end; d = d.plus({ days: 1 })) {
    const cfg = await policy(db, d.toJSDate());
    for (const device of devices) {
      const blocked = blocks
        .filter((b) => b.kind === "holiday" || b.owner === device.id)
        .map((b): Interval => [+b.at, +b.until!]);
      const play = sessions
        .filter((s) => s.deviceId === device.id)
        .map((s) => ({
          interval: [+s.startedAt, +(s.endedAt || end)] as Interval,
          pauses: s.pauses.map((p): Interval => [
            +p.pausedAt,
            +(p.resumedAt || end),
          ]),
        }));
      for (let h = cfg.open; h < cfg.close; h++) {
        const x = +d.plus({ hours: h }),
          y = Math.min(+end, +d.plus({ hours: h + 1 }));
        if (x >= y) continue;
        const point = capacity([[x, y]], blocked, play, 0);
        const k = ((d.weekday + 1) % 7) + "-" + h;
        const band = (heat[k] ??= { used: 0, available: 0, count: 0 });
        band.used += point.used;
        band.available += point.available;
        band.count += Number(point.available > 0);
        used += point.used;
        available += point.available;
      }
    }
  }
  const visits = await db.document.findMany({
    where: { kind: "sale", at, state: "active" },
  });
  const net = visits.reduce(
    (s, d) => s + data(d).net - data(d).refunded + data(d).buffet,
    0,
  );
  return {
    gte,
    end,
    available,
    used,
    billed,
    sales,
    perHour: available ? sales / available : null,
    perUsed: used ? sales / used : null,
    heat,
    canceled: reservations.filter((r) => r.status === "canceled").length,
    noShow: reservations.filter((r) => r.status === "no_show").length,
    discounts: sessions
      .filter((s) => s.discountAmount > 0)
      .map((s) => ({ id: s.id, amount: s.discountAmount })),
    average: visits.length ? net / visits.length : null,
    attachment: visits.length
      ? visits.filter((v) => data(v).buffet > 0).length / visits.length
      : null,
  };
}
// Use complete local days and weight each band by usable station-hours.
// Days before the first recorded session are unknown, not zero occupancy.
export async function outlook(
  db: DB,
  date = local().plus({ days: 1 }).startOf("day"),
) {
  const first = await db.session.findFirst({
    where: { status: { not: "canceled" } },
    orderBy: { startedAt: "asc" },
    select: { startedAt: true },
  });
  const start = date.minus({ weeks: 8 });
  const tracked = first
    ? local(first.startedAt).startOf("day").plus({ days: 1 })
    : date;
  const from = tracked > start ? tracked : start;
  const end = date.minus({ days: 2 });
  if (from > end) return { date: date.toJSDate(), bands: [] };
  const stats = await operations(db, {
    period: "custom",
    from: from.toISODate(),
    to: end.toISODate(),
  });
  const prefix = ((date.weekday + 1) % 7) + "-";
  const bands = Object.entries(stats.heat)
    .filter(([k, b]) => k.startsWith(prefix) && b.available > 0)
    .map(([k, b]) => ({
      hour: Number(k.split("-")[1]),
      samples: b.count,
      occupancy: b.used / b.available,
    }));
  const candidate = bands
    .filter((b) => b.occupancy < 0.25 && b.samples >= 4)
    .sort((a, b) => a.occupancy - b.occupancy)[0];
  return {
    date: date.toJSDate(),
    bands,
    suggestion: candidate
      ? {
          start: date.toISODate(),
          end: date.plus({ days: 1 }).toISODate(),
          from: candidate.hour,
          to: candidate.hour + 1,
        }
      : null,
  };
}
export async function crm(db: DB) {
  const cfg = await policy(db);
  const members = await db.document.findMany({ where: { kind: "member" } });
  const shares = await db.saleShare.findMany({
    where: { net: { gt: 0 } },
    orderBy: { at: "asc" },
  });
  const prefs = await db.document.findMany({
    where: { kind: { in: ["student", "team", "referral", "consent"] } },
  });
  const groups = new Map<string, number>();
  for (const s of shares)
    groups.set(s.invoice, (groups.get(s.invoice) || 0) + 1);
  const scores = (values: number[], v: number) =>
    Math.max(
      1,
      Math.ceil(
        (values.filter((x) => x <= v).length / Math.max(1, values.length)) * 5,
      ),
    );
  const byMember = new Map<string, typeof shares>();
  for (const s of shares) {
    const list = byMember.get(s.member) || [];
    list.push(s);
    byMember.set(s.member, list);
  }
  const all = members.map((m) => {
    const visits = byMember.get(m.owner) || [];
    const gaps = visits
      .slice(1)
      .map((v, i) => (+v.at - +visits[i].at) / 86400000)
      .sort((a, b) => a - b);
    const median =
      gaps.length >= 2
        ? (gaps[Math.floor(gaps.length / 2)] +
            gaps[Math.floor((gaps.length - 1) / 2)]) /
          2
        : null;
    const last = visits.at(-1),
      recency = last ? Math.floor((Date.now() - +last.at) / 86400000) : null;
    const spend = visits.reduce((s, v) => s + num(v.net), 0);
    const inactive =
      recency != null && recency > (median ? 2 * median : cfg.inactive);
    const segment = inactive
      ? "غیرفعال"
      : visits.length < 2
        ? "تازه"
        : spend >= 20000000
          ? "ویژه"
          : "وفادار";
    const history = visits.map((v) => ({
      at: v.at,
      net: v.net,
      game: v.game,
      invoice: v.invoice,
    }));
    const profile = prefs.filter((r) => r.owner === m.owner);
    const hours = visits.map((x) => local(x.at).hour);
    const preferred = hours.sort(
      (a, b) =>
        hours.filter((h) => h === b).length -
        hours.filter((h) => h === a).length,
    )[0];
    const tags = [
      profile.some((x) => x.kind === "student" && data(x).verified) && "دانشجو",
      profile.some((x) => x.kind === "team") && "کاپیتان",
      profile.some((x) => x.kind === "referral") && "دعوت دوست",
    ].filter(Boolean);
    return {
      id: m.owner,
      preferred,
      tags,
      groupVisits: visits.filter((x) => (groups.get(x.invoice) || 0) > 1)
        .length,
      consents: profile
        .filter((x) => x.kind === "consent")
        .map((x) => ({ date: x.at, marketing: data(x).marketing })),
      alias: data(m).alias,
      marketing: data(m).marketing,
      cohort: period(visits[0]?.at || m.at).key,
      frequency: visits.length,
      recency,
      spend,
      segment,
      history,
      games: [...new Set(visits.map((v) => v.game).filter(Boolean))],
      months: [...new Set(visits.map((v) => period(v.at).key))],
    };
  });
  const rec = all.map((c) => -(c.recency ?? 1e9)),
    freq = all.map((c) => c.frequency),
    amount = all.map((c) => c.spend);
  return all.map((c, i) => ({
    ...c,
    rfm: [
      scores(rec, rec[i]),
      scores(freq, freq[i]),
      scores(amount, amount[i]),
    ],
  }));
}
export async function suppress(
  db: DB,
  owner: string,
  c: Document,
  now: Date,
  queued?: Date,
) {
  const member = await get(db, "member:" + owner);
  if (
    !data(member).marketing ||
    c.state !== "active" ||
    (c.until && c.until <= now)
  )
    return true;
  if (
    queued &&
    (await db.saleShare.count({
      where: { member: owner, net: { gt: 0 }, at: { gte: queued } },
    }))
  )
    return true;
  if (
    await db.sessionPlayer.count({
      where: {
        customerId: owner,
        session: { status: { in: ["active", "paused"] } },
      },
    })
  )
    return true;
  if (
    await db.reservation.count({
      where: {
        customerId: owner,
        status: { in: ["confirmed", "started", "pending", "pending_payment"] },
        OR: [{ endsAt: { gt: now } }, { scheduledFor: { gt: now } }],
      },
    })
  )
    return true;
  return (
    (await db.job.count({
      where: {
        owner,
        kind: "marketing",
        state: "sent",
        sent: { gt: local(now).minus({ days: 7 }).toJSDate() },
      },
    })) >= (await policy(db, now)).limit
  );
}
export async function drain(db: DB, now = new Date()) {
  const hour = local(now).hour;
  if (hour < 10 || hour >= 21) return { sent: 0, quiet: true };
  const jobs = await db.job.findMany({
    where: { kind: "marketing", state: "pending", due: { lte: now } },
    take: 100,
    orderBy: { due: "asc" },
  });
  let sent = 0;
  for (const j of jobs) {
    const [id, , time] = j.id.split(":");
    const c = await get(db, id);
    const skip =
      !c || (await suppress(db, j.owner, c, now, new Date(Number(time))));
    const result = await db.job.updateMany({
      where: { id: j.id, state: "pending" },
      data: {
        state: skip ? "suppressed" : "sent",
        attempts: { increment: 1 },
        sent: skip ? null : now,
      },
    });
    if (!skip) sent += result.count;
  }
  return { sent };
}
export async function growth(db: DB, a: Actor, action: string, p: Input) {
  if (action === "waitlist") {
    role(a, "customer");
    const slot = day(p.date).plus({ hours: num(p.hour, 0, 23) });
    const device = await db.device.findFirstOrThrow({
      where: { id: str(p.device), active: true },
    });
    check(slot > local(), "زمان گذشته است");
    const { summary } = await import("./club");
    const { perks } = await summary(db, a.id);
    const cfg = await policy(db);
    check(
      slot.hour >= cfg.open && slot.hour < cfg.close,
      "خارج از ساعت فعالیت",
    );
    return add(
      db,
      "waitlist",
      a.id,
      {
        device: device.id,
        title: device.label,
        priority: perks.priority,
        queued: Date.now(),
      },
      "wait:" + device.id + ":" + slot.toMillis() + ":" + a.id,
      slot.toJSDate(),
    );
  }
  if (action === "shift") {
    role(a, "manager", "worker");
    const cash = num(p.cash, 0);
    return add(db, "shift", a.id, {
      cash,
      kind: str(p.kind),
      note: str(p.note),
      checked: p.checked === true,
      difference: cash - (await balance(db, "cash")),
    });
  }
  role(a, "manager");
  if (action === "drain") return drain(db);
  if (action === "campaign") {
    const title = str(p.title),
      trigger = str(p.trigger),
      delay = num(p.delay, 0, 365),
      limit = num(p.limit, 1),
      cost = num(p.cost, 0);
    const today = local(),
      soon = today.plus({ days: 7 }).toJSDate();
    const event = new Set<string>();
    if (trigger === "تولد") {
      const m = period();
      for (const c of await db.customer.findMany({
        where: { birthDate: { not: null } },
        select: { birthDate: true, id: true },
      })) {
        const birth = period(c.birthDate!);
        if (birth.jd === m.jd && birth.key.slice(5) === m.key.slice(5))
          event.add(c.id);
      }
    } else if (trigger === "انقضا") {
      for (const l of await db.promoLot.findMany({
        where: { balance: { gt: 0 }, expires: { gt: new Date(), lt: soon } },
      }))
        event.add(l.owner);
    } else if (trigger === "اشتراک") {
      for (const d of await db.document.findMany({
        where: {
          kind: "ticket",
          state: "active",
          until: { gt: new Date(), lt: soon },
        },
      }))
        event.add(d.owner);
    } else if (trigger === "رزرو رهاشده") {
      for (const r of await db.reservation.findMany({
        where: {
          status: "expired",
          updatedAt: { gte: today.minus({ days: 7 }).toJSDate() },
        },
      }))
        if (r.customerId) event.add(r.customerId);
    } else if (trigger === "سطح") {
      for (const j of await db.job.findMany({
        where: {
          id: { startsWith: "tier:" },
          due: { gte: today.minus({ days: 7 }).toJSDate() },
        },
      }))
        event.add(j.owner);
    }
    const people = (await crm(db)).filter(
      (r) =>
        r.marketing &&
        (event.has(r.id) ||
          r.tags.includes(trigger) ||
          ["بازی تازه", "مسابقه"].includes(trigger) ||
          (trigger === "بازخورد" && r.recency === 0) ||
          trigger === "همه" ||
          trigger === r.segment ||
          (trigger === "دومین دیدار" && r.frequency === 1) ||
          (["14", "30", "60"].includes(trigger) &&
            (r.recency ?? 0) >= Number(trigger))),
    );
    const audience = [];
    for (const person of people)
      if (
        !(await suppress(
          db,
          person.id,
          { state: "active", until: null } as Document,
          new Date(),
        ))
      )
        audience.push(person.id);
    const ids = audience
      .sort((a, b) => digest(title + a).localeCompare(digest(title + b)))
      .slice(0, limit);
    const holdout = Math.floor(ids.length / 10),
      price = num((ids.length - holdout) * cost, 0);
    const window = num(p.window || 7, 1, 365);
    const hash = digest(
      JSON.stringify([ids, title, trigger, delay, cost, price, window]),
    );
    if (!p.hash) return { hash, price, holdout, count: ids.length };
    check(p.hash === hash, "مخاطبان تغییر کرده‌اند", 409);
    const c = await add(db, "campaign", a.id, {
      title,
      trigger,
      delay,
      cost,
      limit,
      holdout,
      price,
      window,
    });
    const due = local(c.at).plus({ days: delay }).toJSDate();
    for (const [i, owner] of ids.entries())
      await db.job.create({
        data: {
          id: c.id + ":" + owner + ":" + Number(c.at),
          owner,
          body: title,
          state: i < holdout ? "control" : "pending",
          kind: "marketing",
          due,
        },
      });
    return c.id;
  }
  if (action === "holiday" || action === "outage") {
    const start = day(p.date).plus({ hours: num(p.from, 0, 23) }),
      end = day(p.date).plus({ hours: num(p.to, 1, 24) });
    check(end > start);
    return add(
      db,
      action,
      action === "holiday" ? a.id : str(p.device),
      { title: str(p.title) },
      undefined,
      start.toJSDate(),
      end.toJSDate(),
    );
  }
  if (action === "stock") {
    const id = str(p.id),
      qty = num(p.qty, 1, 1000000),
      amount = num(p.cost, 0) * qty;
    const movement = await add(db, "stock", id, {
      qty,
      amount,
      waste: p.waste === true,
      title: str(p.title),
    });
    const changed = await db.menuItem.updateMany({
      where: { id, stock: p.waste ? { gte: qty } : { not: null } },
      data: { stock: { increment: p.waste ? -qty : qty } },
    });
    check(changed.count, "موجودی محدود کافی نیست", 409);
    if (amount)
      await post(
        db,
        a.id,
        movement.id,
        "stock",
        str(p.title),
        p.waste
          ? { "expense:waste": amount, inventory: -amount }
          : { inventory: amount, bank: -amount },
      );
    return movement;
  }
  if (action === "ask") {
    const period = p.period === "week" ? "week" : "day";
    const report = await operations(db, { period });
    const phrases: Record<string, string> = {
      فروش: "فروش خالص بازی " + report.sales.toLocaleString("fa-IR") + " تومان",
      ظرفیت:
        "ساعت قابل استفاده " +
        report.available.toLocaleString("fa-IR") +
        " و ساعت فعال " +
        report.used.toLocaleString("fa-IR"),
      رزرو:
        "لغو " +
        report.canceled.toLocaleString("fa-IR") +
        " و عدم حضور " +
        report.noShow.toLocaleString("fa-IR"),
    };
    phrases["جمع‌بندی"] = [
      period === "week" ? "گزارش هفته تا این لحظه" : "گزارش امروز تا این لحظه",
      ...Object.values(phrases),
      "تخفیف‌های نیازمند بررسی " +
        report.discounts.length.toLocaleString("fa-IR"),
    ].join(" • ");
    check(Object.hasOwn(phrases, str(p.question)), "فقط گزارش مجاز است");
    return {
      text: phrases[str(p.question)],
      link: "/admin/center?section=growth&period=" + period,
    };
  }
  check(false, "عملیات نامعتبر");
}
export async function growthView(db: DB, p: Input) {
  const customers = await crm(db);
  const docs = await db.document.findMany({
    where: {
      kind: {
        in: [
          "campaign",
          "shift",
          "stock",
          "outage",
          "holiday",
          "waitlist",
          "combo",
        ],
      },
    },
    orderBy: { at: "desc" },
    take: 200,
  });
  const jobs = await db.job.groupBy({
    by: ["state"],
    where: { kind: "marketing" },
    _count: true,
  });
  const menu = await db.menuItem.findMany({
    select: { id: true, name: true, stock: true },
  });
  const cohorts = new Map<string, { members: number; returned: number }>();
  for (const customer of customers) {
    if (!customer.frequency) continue;
    const next = period(period(day(customer.cohort + "-01").toJSDate()).end);
    if (next.end > new Date()) continue;
    const row = cohorts.get(customer.cohort) || { members: 0, returned: 0 };
    row.members++;
    if (customer.months.includes(next.key)) row.returned++;
    cohorts.set(customer.cohort, row);
  }
  return {
    review: await performanceReview(db, p, customers),
    cohorts: Array.from(cohorts, ([month, row]) => ({ month, ...row })),
    outlook: await outlook(db),
    customers,
    docs,
    jobs,
    menu,
    stats: await operations(db, p),
    repeat: customers.length
      ? customers.filter((c) => c.frequency >= 2).length / customers.length
      : null,
  };
}

async function performanceReview(
  db: DB,
  p: Input,
  customers: Awaited<ReturnType<typeof crm>>,
) {
  const span = range(p);
  const acquired = customers.filter(
    (c) =>
      c.history.length &&
      c.history[0].at >= span.gte &&
      c.history[0].at < span.lt,
  ).length;
  const aggregate = await db.journalLine.aggregate({
    where: {
      account: "expense:marketing",
      entry: { status: "posted", at: span },
    },
    _sum: { amount: true },
  });
  const marketing =
    aggregate._sum.amount == null ? null : num(aggregate._sum.amount);
  const liability = -num(
    (
      await db.journalLine.aggregate({
        where: {
          account: { startsWith: "promo:" },
          entry: { status: "posted", at: { lt: span.lt } },
        },
        _sum: { amount: true },
      })
    )._sum.amount ?? 0,
  );
  const rewards =
    (await balance(db, "reward", span)) +
    (await balance(db, "rewardExpired", span));
  const cost =
    p.overhead != null && p.overhead !== ""
      ? rewards + num(p.overhead, 0)
      : null;
  const roi =
    cost != null && cost > 0 && p.incremental != null && p.incremental !== ""
      ? (num(p.incremental) - cost) / cost
      : null;
  const canceled = await db.reservation.groupBy({
    by: ["customerId"],
    where: { customerId: { not: null }, status: "canceled", canceledAt: span },
    _count: true,
  });
  const refunds = await db.journalEntry.findMany({
    where: { action: { startsWith: "refund:" }, at: span },
    select: {
      id: true,
      at: true,
      source: true,
      reason: true,
      lines: { select: { amount: true } },
    },
    orderBy: { at: "desc" },
  });
  return {
    acquired,
    marketing,
    liability,
    rewards,
    cost,
    roi,
    cac:
      acquired && marketing != null && marketing >= 0
        ? marketing / acquired
        : null,
    cancellations: canceled.filter((r) => r._count >= 2),
    refunds: refunds.map(({ lines, ...x }) => ({
      ...x,
      amount: lines.reduce((s, l) => s + Math.max(0, num(l.amount)), 0),
    })),
  };
}
