import { operations } from "./growth";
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
  ratio,
  role,
  str,
  balance,
  revise,
} from "./core";
import { randomUUID } from "crypto";
import { Asset } from "@prisma/client";
export type Flow = { date: Date; value: number };
export const monthRate = (r: number) => Math.expm1(Math.log1p(r) / 12);
export function npv(flows: Flow[], r: number) {
  check(
    Number.isFinite(r) && r > -1 && flows.length,
    "نرخ یا جریان نامعتبر است",
  );
  const initial = local(flows[0].date).startOf("day");
  return flows.reduce(
    (s, f) =>
      s +
      f.value /
        Math.pow(
          1 + r,
          local(f.date).startOf("day").diff(initial, "days").days / 365,
        ),
    0,
  );
}
export function xirr(flows: Flow[]) {
  const signs = flows.map((f) => Math.sign(f.value)).filter(Boolean);
  if (signs.filter((s, i) => i && s !== signs[i - 1]).length !== 1) return null;
  let lo = -0.999999,
    hi = 10000,
    fl = npv(flows, lo);
  if (fl * npv(flows, hi) >= 0) return null;
  for (let i = 0; i < 150; i++) {
    const mid = (lo + hi) / 2,
      f = npv(flows, mid);
    if (Math.abs(f) < 0.00001) return mid;
    if (f * fl > 0) {
      lo = mid;
      fl = f;
    } else hi = mid;
  }
  return null;
}
export function investment(flows: Flow[], r?: number) {
  const sorted = [...flows].sort((a, b) => +a.date - +b.date);
  const invested = sorted.reduce((s, x) => s - Math.min(0, x.value), 0),
    net = sorted.reduce((s, x) => s + x.value, 0);
  const recovery = (rate: number) => {
    let sum = 0,
      negative = false;
    for (const f of sorted) {
      sum += npv([{ date: sorted[0].date, value: 0 }, f], rate);
      if (sum < 0) negative = true;
      else if (negative) return f.date;
    }
    return null;
  };
  return {
    flows: sorted,
    invested,
    net,
    roi: invested ? net / invested : null,
    irr: xirr(sorted),
    payback: recovery(0),
    discounted: r != null ? recovery(r) : null,
    npv: r != null && sorted.length ? npv(sorted, r) : null,
    monthly: r != null ? monthRate(r) : null,
  };
}
export const lives = {
  کنسول: 48,
  تلویزیون: 60,
  دسته: 12,
  مبلمان: 60,
  شبکه: 48,
  دوربین: 60,
  تهویه: 84,
  دکور: 60,
};
export function depreciation(
  cost: number,
  residual: number,
  life: number,
  used: number,
  units = 1,
) {
  const basis = num(cost, 1) - num(residual, 0, cost);
  num(life, 1);
  num(used, 0);
  num(units, 1);
  return (
    ratio(basis, Math.min(life, used + units), life) -
    ratio(basis, Math.min(life, used), life)
  );
}
export async function register(
  db: DB,
  source: string,
  p: Input,
  start: Date,
  cost: number,
) {
  return db.asset.create({
    data: {
      title: str(p.title),
      serial: p.serial ? str(p.serial) : null,
      start,
      cost: num(cost, 1),
      residual: num(p.residual, 0, cost),
      life: num(p.life, 1, 1e8),
      method: p.method === "usage" ? "usage" : "monthly",
      invoice: source,
    },
  });
}
export async function depreciate(
  db: DB,
  actor: string,
  asset: Asset,
  when: Date,
  units: number,
) {
  const m = period(when),
    id = "dep:" + asset.id + ":" + m.key;
  if (await get(db, id)) return 0;
  check(
    asset.start < m.end &&
      m.end <= new Date() &&
      (!asset.disposed || asset.disposed >= m.end),
    "دوره باز یا خارج از عمر دارایی است",
  );
  const used = (
    await db.document.findMany({
      where: { kind: "depreciation", owner: asset.id },
    })
  ).reduce((s, d) => s + data(d).units, 0);
  const count = asset.method === "usage" ? num(units, 1) : 1;
  const value = depreciation(
    num(asset.cost),
    num(asset.residual),
    asset.life,
    used,
    count,
  );
  if (!value) return 0;
  await add(db, "depreciation", asset.id, { units: count, value }, id, m.start);
  await post(
    db,
    actor,
    asset.id,
    "dep:" + m.key,
    "استهلاک " + asset.title,
    { "expense:depreciation": value, ["accumulated:" + asset.id]: -value },
    new Date(+m.end - 1),
  );
  return value;
}
import { reconciliation } from "./history";
function forecast(input: unknown) {
  if (!input) return [];
  const rows = str(input, 600).split("|");
  check(rows.length <= 12, "حداکثر ۱۲ جریان وارد کنید");
  return rows.map((row) => {
    const parts = row.trim().split(/\s+/);
    check(parts.length === 2, "تاریخ و مبلغ را با فاصله جدا کنید");
    const date = day(parts[0]).toJSDate();
    check(date > new Date(), "تاریخ پیش‌بینی باید پس از امروز باشد");
    return { date, value: num(parts[1]) };
  });
}
import { range } from "./period";
export async function report(db: DB, p: Input) {
  const span = range(p);
  const entries = await db.journalEntry.findMany({
    where: { at: { lt: span.lt } },
    include: { lines: true },
    orderBy: { at: "asc" },
  });
  const accounts: Record<
    string,
    { opening: number; movement: number; closing: number }
  > = {};
  const owner: Flow[] = [],
    project: Flow[] = [];
  for (const e of entries) {
    let cash = 0,
      capital = 0,
      exclude = false;
    for (const l of e.lines) {
      const n = num(l.amount),
        row = (accounts[l.account] ??= { opening: 0, movement: 0, closing: 0 });
      row.closing += n;
      if (e.at < span.gte) row.opening += n;
      else row.movement += n;
      if (
        ["cash", "bank"].includes(l.account) ||
        /^(petty|reserve):/.test(l.account)
      )
        cash += n;
      if (l.account.startsWith("capital:")) capital += n;
      if (/^(capital:|loan|opening|expense:interest)/.test(l.account))
        exclude = true;
    }
    if (capital) owner.push({ date: e.at, value: capital });
    if (!exclude && cash) project.push({ date: e.at, value: cash });
  }
  const sum = (prefix: string) =>
    Object.entries(accounts).reduce(
      (s, [k, v]) => s + (k.startsWith(prefix) ? v.movement : 0),
      0,
    );
  const sales = -sum("sales:"),
    gross = sales - sum("cogs"),
    dep = sum("expense:depreciation"),
    interest = sum("expense:interest"),
    tax = sum("expense:tax");
  const net = gross - sum("expense:") - sum("reward") - sum("redemption"),
    ebit = net + tax + interest,
    ebitda = ebit + dep;
  const rate =
    p.rate !== undefined && p.rate !== ""
      ? num(p.rate, -9999, 10000000) / 10000
      : undefined;
  const terminal = p.terminal ? num(p.terminal) : null;
  const capitalIn = -owner.reduce((sum, x) => sum + x.value, 0);
  const futureOwner = forecast(p.futureOwner),
    futureProject = forecast(p.futureProject);
  if (terminal != null) {
    check(
      futureOwner.every((f) => f.date < span.lt),
      "ارزش پایانی باید در انتهای آخرین دوره پیش‌بینی باشد",
    );
    futureOwner.push({ value: terminal, date: new Date(+span.lt - 1) });
  }
  const scenarios = {
    owner: futureOwner.length
      ? investment([...owner, ...futureOwner], rate)
      : null,
    project: futureProject.length
      ? investment([...project, ...futureProject], rate)
      : null,
  };
  const reminders = await db.document.findMany({
    where: { kind: "assetService", state: "active" },
    orderBy: { at: "asc" },
  });
  const fcf = project
    .filter((x) => x.date >= span.gte)
    .reduce((sum, x) => sum + x.value, 0);
  const economic =
    rate != null && p.capital
      ? ebit -
        tax -
        num(p.capital, 0) *
          Math.expm1(
            (Math.log1p(rate) *
              local(span.lt).diff(local(span.gte), "days").days) /
              365,
          )
      : null;
  let breakEven = null;
  if (p.contribution && p.fixed) {
    const stats = await operations(db, p);
    if (stats.available)
      breakEven = num(p.fixed, 0) / (num(p.contribution, 1) * stats.available);
  }
  const assets = [];
  for (const x of await db.asset.findMany({
    where: { start: { lt: span.lt } },
  })) {
    const events = await db.document.findMany({
      where: {
        owner: x.id,
        kind: { in: ["valuation", "repair", "depreciation"] },
        at: { lt: span.lt },
      },
      orderBy: { at: "desc" },
    });
    const value = events.find((e) => e.kind === "valuation"),
      book = num(x.cost) + (accounts["accumulated:" + x.id]?.closing || 0);
    assets.push({
      ...x,
      book,
      services: reminders.filter((r) => r.owner === x.id),
      events,
      resale: data(value).resale,
      gap: value ? data(value).replacement - data(value).resale : null,
      stale: !value || +span.lt - +value.at > 90 * 86400000,
    });
  }
  const sensitivities = String(p.rates || "30,40,50,60")
    .split(/[,،]/)
    .map((s) => num(s, -99, 10000))
    .map((rate) => ({
      rate,
      owner: owner.length ? npv(owner, rate / 100) : null,
      project: project.length ? npv(project, rate / 100) : null,
    }));
  return {
    span,
    economic,
    legacy: await reconciliation(db, span),
    scenarios,
    future: { owner: futureOwner, project: futureProject },
    terminal,
    breakEven,
    fcf,
    capitalIn,
    entries: entries.filter((e) => e.at >= span.gte),
    accounts,
    sales,
    gross,
    net,
    ebit,
    ebitda,
    interest,
    tax,
    dep,
    assets,
    owner: investment(owner, rate),
    project: investment(project, rate),
    sensitivities,
  };
}
export const categories: Record<string, string> = {
  سرمایه: "capital:owner",
  برداشت: "capital:draw",
  دارایی: "asset",
  ودیعه: "depositAsset",
  وام: "loan",
  "بازپرداخت وام": "loan",
  اجاره: "expense:rent",
  قبوض: "expense:utility",
  تعمیر: "expense:repairs",
  تبلیغ: "expense:marketing",
  اشتراک: "expense:subscription",
  سایر: "expense:other",
  حقوق: "expense:payroll",
  بهره: "expense:interest",
  مالیات: "expense:tax",
  موجودی: "inventory",
  رویداد: "sales:event",
  "فروش دیگر": "sales:other",
  "فروش اشتراک": "deferred",
  "مصرف اشتراک": "sales:subscription",
};
export async function book(db: DB, actor: string, source: string, p: Input) {
  const kind = str(p.category),
    account = categories[kind],
    n = num(p.amount, 1),
    when = day(p.date).toJSDate();
  check(
    Object.hasOwn(categories, kind) && when <= new Date(),
    "دسته یا تاریخ نامعتبر",
  );
  const cash =
    p.account === "صندوق"
      ? "cash"
      : p.account === "پرداختنی"
        ? "vendor"
        : p.account === "بانک"
          ? "bank"
          : "";
  check(cash, "حساب نامعتبر");
  const credit = [
    "سرمایه",
    "وام",
    "رویداد",
    "فروش دیگر",
    "فروش اشتراک",
    "مصرف اشتراک",
  ].includes(kind);
  const amount = credit ? -n : n;
  if (kind === "دارایی") await register(db, source, p, when, n);
  if (kind === "مصرف اشتراک")
    check(-(await balance(db, "deferred")) >= n, "مانده تعهد کافی نیست");
  return post(
    db,
    actor,
    source,
    "book",
    str(p.description || kind),
    {
      [account]: amount,
      [kind === "مصرف اشتراک" ? "deferred" : cash]: -amount,
    },
    when,
  );
}
export async function finance(db: DB, a: Actor, action: string, p: Input) {
  role(a, "manager");
  if (action === "book") return book(db, a.id, randomUUID(), p);
  if (action === "vendor") {
    const n = num(p.amount, 1, -(await balance(db, "vendor")));
    return post(db, a.id, randomUUID(), "vendor", str(p.reason), {
      vendor: n,
      bank: -n,
    });
  }
  const asset = await db.asset.findUniqueOrThrow({ where: { id: str(p.id) } }),
    at = day(p.date).toJSDate();
  if (action === "scheduleService") {
    check(
      !asset.disposed &&
        at >= local(asset.start).startOf("day").toJSDate() &&
        at >= local().startOf("day").toJSDate(),
      "تاریخ سرویس نامعتبر است",
    );
    return add(
      db,
      "assetService",
      asset.id,
      { title: asset.title, reason: str(p.reason) },
      undefined,
      at,
    );
  }
  if (action === "depreciate")
    return depreciate(db, a.id, asset, at, num(p.units || 1, 1));
  check(
    !asset.disposed &&
      at >= local(asset.start).startOf("day").toJSDate() &&
      at <= new Date(),
    "تاریخ نامعتبر",
  );
  if (action === "completeService") {
    const row = await get(db, str(p.service));
    check(
      row?.owner === asset.id &&
        row.kind === "assetService" &&
        row.state === "active",
      "یادآوری فعال نیست",
      409,
    );
    await revise(db, row, p.version, "completed");
    return add(
      db,
      "repair",
      asset.id,
      { service: row.id, reason: str(p.reason), actor: a.id },
      undefined,
      at,
    );
  }
  if (action === "valuation")
    return add(
      db,
      "valuation",
      asset.id,
      {
        resale: num(p.resale, 0),
        replacement: num(p.replacement, 0),
        source: str(p.source),
      },
      undefined,
      at,
    );
  if (action === "repair")
    return add(
      db,
      "repair",
      asset.id,
      { reason: str(p.reason) },
      undefined,
      at,
    );
  check(action === "dispose");
  const amount = num(p.amount, 0),
    cost = num(asset.cost),
    acc = -(await balance(db, "accumulated:" + asset.id));
  await post(
    db,
    a.id,
    asset.id,
    "dispose",
    str(p.reason),
    {
      asset: -cost,
      ["accumulated:" + asset.id]: acc,
      bank: amount,
      "expense:disposal": cost - acc - amount,
    },
    at,
  );
  await db.document.updateMany({
    where: { owner: asset.id, kind: "assetService", state: "active" },
    data: { state: "canceled", version: { increment: 1 } },
  });
  return db.asset.update({ where: { id: asset.id }, data: { disposed: at } });
}
