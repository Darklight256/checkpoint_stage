import { Prisma, Document } from "@prisma/client";
import { createHash, randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import {
  toJalaali,
  toGregorian,
  isValidJalaaliDate,
  jalaaliMonthLength,
} from "jalaali-js";
import Decimal from "decimal.js";
import { prisma } from "../prisma";
export type DB = Prisma.TransactionClient;
export type Actor = { id: string; role: string };
export type Input = Record<string, unknown>;
export const enabled = () => process.env.CHECKPOINT_V2 === "1";
export const digest = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
export const json = (x: unknown) =>
  JSON.stringify(x, (_, v) => (typeof v === "bigint" ? num(v) : v));
export const data = (d?: Pick<Document, "data"> | null) =>
  JSON.parse(d?.data || "{}");
export class Fault extends Error {
  constructor(
    message: string,
    public status = 422,
    public field = "form",
  ) {
    super(message);
  }
}
export function check(
  value: unknown,
  message = "اطلاعات نامعتبر است",
  status = 422,
  field = "form",
): asserts value {
  if (!value) throw new Fault(message, status, field);
}
export function role(a: Actor, ...roles: string[]) {
  check(roles.includes(a.role), "دسترسی ندارید", 403);
}
export const digits = (s: unknown) =>
  String(s ?? "")
    .replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) & 15))
    .trim();
export function str(s: unknown, max = 250) {
  check(
    typeof s === "string" && s.trim() && s.length <= max,
    "متن الزامی یا طول آن نامعتبر است",
  );
  return s.trim();
}
export function num(v: unknown, min = -9e14, max = 9e14, field = "amount") {
  const s = digits(v).replace(/[,٬]/g, ""),
    n = Number(s);
  check(
    /^-?\d+$/.test(s) && Number.isSafeInteger(n) && n >= min && n <= max,
    "عدد صحیح در بازه مجاز وارد کنید",
    422,
    field,
  );
  return n;
}
export const ratio = (n: number, b: number, d = 10000) =>
  num(new Decimal(n).mul(b).div(d).toFixed(0, Decimal.ROUND_HALF_UP));
export function allocate(n: number, weights: number[]) {
  const sum = weights.reduce((x, y) => x + num(y, 0), 0);
  check(sum > 0);
  let acc = 0,
    last = 0;
  return weights.map((w) => {
    acc += w;
    const end = ratio(n, acc, sum),
      piece = end - last;
    last = end;
    return piece;
  });
}
export const zone = "Asia/Tehran",
  local = (date = new Date()) => DateTime.fromJSDate(date, { zone });
export function day(s: unknown) {
  const key = digits(s).replaceAll("/", "-");
  check(/^\d{4}-\d{1,2}-\d{1,2}$/.test(key), "تاریخ نامعتبر است", 422, "date");
  let [year, month, day] = key.split("-").map(Number);
  if (year < 1700) {
    check(isValidJalaaliDate(year, month, day), "تاریخ شمسی نامعتبر است");
    const g = toGregorian(year, month, day);
    year = g.gy;
    month = g.gm;
    day = g.gd;
  }
  const t = DateTime.fromObject({ year, month, day }, { zone });
  check(t.isValid, "تاریخ نامعتبر است");
  return t;
}
export function period(date = new Date()) {
  const t = local(date),
    { jy, jm, jd } = toJalaali(t.year, t.month, t.day);
  const key = jy + "-" + String(jm).padStart(2, "0"),
    days = jalaaliMonthLength(jy, jm),
    start = day(key + "-01");
  return {
    key,
    days,
    jd,
    start: start.toJSDate(),
    end: start.plus({ days }).toJSDate(),
  };
}
export const get = (db: DB, id: string) =>
  db.document.findUnique({ where: { id } });
export function add(
  db: DB,
  kind: string,
  owner: string,
  value: unknown,
  id?: string,
  at?: Date,
  until?: Date,
  state = "active",
) {
  return db.document.create({
    data: { kind, owner, id, data: json(value), at, until, state },
  });
}
export async function revise(
  db: DB,
  row: Document,
  version: unknown,
  state: string,
  value: unknown = data(row),
) {
  const result = await db.document.updateMany({
    where: { id: row.id, version: num(version, 1) },
    data: { state, data: json(value), version: { increment: 1 } },
  });
  check(result.count, "نسخه تغییر کرده، تازه کنید", 409);
}
export async function notify(db: DB, id: string, owner: string, body: string) {
  return db.job.upsert({
    where: { id },
    create: { id, owner, kind: "service", body, state: "inbox" },
    update: {},
  });
}
export async function post(
  db: DB,
  actor: string,
  source: string,
  action: string,
  reason: string,
  lines: Record<string, number>,
  at = new Date(),
  policy = "200",
  reversalOf?: string,
) {
  const create = Object.entries(lines)
    .filter(([, n]) => num(n) !== 0)
    .map(([account, amount]) => ({ account, amount: BigInt(amount) }));
  check(
    create.length >= 2 && create.reduce((s, l) => s + l.amount, 0n) === 0n,
    "سند تراز نیست",
  );
  return db.journalEntry.create({
    data: {
      actor,
      source,
      action,
      reason: str(reason, 500),
      policy,
      at,
      reversalOf,
      lines: { create },
    },
  });
}
export async function balance(
  db: DB,
  account: string,
  at?: { gte?: Date; lt?: Date },
) {
  const r = await db.journalLine.aggregate({
    _sum: { amount: true },
    where: { account, entry: { status: "posted", at } },
  });
  return num(r._sum.amount ?? 0);
}
// Existing walletBalance remains the sole spendable projection, including legacy refunds.
export async function wallet(
  db: DB,
  actor: string,
  owner: string,
  amount: number,
  source: string,
  reason: string,
  against = "bank",
) {
  num(amount);
  const changed = await db.customer.updateMany({
    where: {
      id: owner,
      walletBalance: { gte: Math.max(0, -amount), lte: 9e14 - amount },
    },
    data: { walletBalance: { increment: amount } },
  });
  check(changed.count, "اعتبار نقدی کافی نیست", 409);
  if (enabled() && amount)
    await post(db, actor, source, "wallet", reason, {
      ["paid:" + owner]: -amount,
      [against]: amount,
    });
}
export const defaults = {
  tiers: [0, 100, 250, 500, 1000, 2000],
  rates: [100, 200, 300, 400, 500, 600],
  birthday: [0, 0, 0, 0, 0, 0],
  advanceDays: [0, 0, 0, 0, 0, 0],
  priority: [0, 0, 0, 0, 0, 0],
  guests: [0, 0, 0, 0, 0, 0],
  entries: [0, 0, 0, 0, 0, 0],
  cap: 2000,
  expiry: 30,
  window: 90,
  budget: 500,
  float: 3000000,
  alert: 500000,
  threshold: 500000,
  sideCap: 5000000,
  base: 30000000,
  limit: 2,
  inactive: 30,
  open: 12,
  close: 24,
  brackets: [500, 800, 1000, 1200, 1500],
  side: [1000, 500, 200, 15000, 10000, 500000, 500000, 500000, 500000],
};
export async function policy(db: DB, at = new Date()) {
  const d = await db.document.findFirst({
    where: { kind: "policy", at: { lte: at } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
  });
  return { ...defaults, ...data(d), id: d?.id || "200" } as typeof defaults & {
    id: string;
  };
}
export function config(input: Input) {
  const out = { ...defaults };
  for (const k of Object.keys(defaults) as (keyof typeof defaults)[]) {
    const old = defaults[k],
      v = input[k] ?? old;
    if (Array.isArray(old)) {
      const arr = digits(v)
        .split(/[,،]/)
        .map((s, i) =>
          num(
            s,
            0,
            k === "advanceDays"
              ? 30
              : k === "entries" || k === "guests"
                ? 100
                : k === "tiers" || k === "birthday" || (k === "side" && i > 2)
                  ? 1e8
                  : 10000,
          ),
        );
      check(
        arr.length === old.length &&
          (k !== "tiers" ||
            (arr[0] === 0 && arr.every((n, i) => i === 0 || n > arr[i - 1]))),
        "سطوح را به ترتیب وارد کنید",
      );
      Object.assign(out, { [k]: arr });
    } else
      Object.assign(out, {
        [k]: num(v, 0, ["budget", "cap"].includes(k) ? 10000 : 9e14, k),
      });
  }
  check(
    out.open < out.close &&
      out.close <= 24 &&
      out.expiry &&
      out.window &&
      out.alert <= out.float &&
      out.expiry <= 3650 &&
      out.window <= 3650,
    "تنظیمات ناسازگار است",
  );
  return out;
}
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, canonical(x)]),
    );
  return v;
}
export async function command(
  a: Actor,
  key: string,
  action: string,
  p: Input,
  run: (tx: DB) => Promise<unknown>,
  requestId = randomUUID() as string,
) {
  check(/^[\w:-]{8,120}$/.test(key), "شناسه درخواست لازم است");
  const id = a.role + ":" + a.id + ":" + key,
    hash = digest(json(canonical({ action, p })));
  try {
    return await prisma.$transaction(
      async (tx) => {
        // First operation is a write, serializing read/check/write on SQLite.
        const token = randomUUID();
        const r = await tx.commandLog.upsert({
          where: { id },
          create: { id, actor: a.id, requestId, action, hash, result: token },
          update: { id },
        });
        check(
          r.hash === hash,
          "شناسه قبلاً برای درخواست دیگری استفاده شده",
          409,
        );
        if (r.result !== token) return JSON.parse(r.result);
        const value = await run(tx);
        const result = json({
          ok: true,
          reference: requestId,
          value: value ?? null,
        });
        await tx.commandLog.update({ where: { id }, data: { result } });
        return JSON.parse(result);
      },
      { timeout: 30000, maxWait: 10000 },
    );
  } catch (e) {
    await prisma.activityLog
      .create({
        data: {
          action: "v2.denied",
          entityId: requestId,
          details: json({
            actor: a.id,
            status: e instanceof Fault ? e.status : 409,
          }),
        },
      })
      .catch(() => {});
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2025", "P2034"].includes(e.code)
    )
      throw new Fault("سند تکراری یا تغییر یافته است", 409);
    throw e;
  }
}
