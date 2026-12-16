import { SaleShare, Session, Reservation } from "@prisma/client";
import {
  DB,
  Actor,
  Input,
  add,
  check,
  data,
  day,
  digits,
  get,
  local,
  num,
  period,
  allocate,
  revise,
  role,
  str,
  post,
} from "./core";
import { capacity } from "./growth";
import { award } from "./club";
export const templates = [
  ["نخستین بازی", "visit", 1, "minutes", 20],
  ["دومین دیدار در هفته", "return", 2, "coins", 20000],
  ["سه دیدار هفته", "week", 3, "coins", 30000],
  ["ظهر پرامتیاز", "noon", 1, "xp", 2],
  ["گروه چهارنفره", "group", 4, "coins", 25000],
  ["سه بازی متفاوت", "games", 3, "badge", 1],
  ["اولین رزرو آنلاین", "online", 1, "coins", 15000],
  ["دو هفته پیاپی", "streak", 2, "coins", 10000],
  ["چهار هفته پیاپی", "streak", 4, "coins", 25000],
  ["هشت هفته پیاپی", "streak", 8, "minutes", 30],
  ["دوازده هفته پیاپی", "streak", 12, "minutes", 60],
];
const week = (d: Date) =>
  local(d)
    .startOf("day")
    .minus({ days: (local(d).weekday + 1) % 7 });
export function rule(p: Input) {
  const event = str(p.event),
    kind = str(p.kind),
    amount = num(p.amount, 1),
    start = day(p.start),
    end = day(p.end);
  const from = num(p.from, 0, 23),
    to = num(p.to, 1, 24);
  check(
    templates.some((x) => x[1] === event) &&
      ["coins", "minutes", "badge", "xp"].includes(kind) &&
      from < to &&
      end > start,
    "قانون ناسازگار است",
  );
  const days = digits(p.days);
  const audience = str(p.audience || "همه");
  check(
    ["همه", "دانشجو", "گروهی", "تازه", "بازگشتی"].includes(audience),
    "گروه مخاطب نامعتبر",
  );
  check(/^[0-6]+$/.test(days));
  const budget = num(p.budget, 0);
  check(kind !== "coins" || budget >= amount, "بودجه کمتر از پاداش است");
  const guaranteed = p.guaranteed === true;
  const stock = num(p.stock, 1);
  check(event !== "noon" || kind === "xp", "پاداش بازه ظهر باید امتیاز باشد");
  check(
    !guaranteed || (kind === "coins" && budget === num(stock * amount, 1)),
    "برای تضمین سکه، بودجه باید برابر ظرفیت ضرب در پاداش باشد",
  );
  return {
    guaranteed,
    title: str(p.title),
    event,
    kind,
    amount,
    from,
    to,
    days,
    start: start.toJSDate(),
    end: end.toJSDate(),
    budget,
    stock,
    cooldown: num(p.cooldown, 0),
    threshold: num(p.threshold, 1),
    window: num(p.window, 1),
    audience,
    stack: p.stack === true,
  };
}
export async function missions(
  db: DB,
  actor: string,
  s: SaleShare,
  size: number,
  index: number,
  session: Session & { reservation: Reservation | null },
) {
  const owner = s.member,
    now = local(s.at),
    wk = week(s.at);
  const visits = await db.saleShare.findMany({
    where: { member: owner, net: { gt: 0 } },
    orderBy: { at: "asc" },
  });
  const weeks = new Set(visits.map((v) => week(v.at).toISODate()));
  let streak = 1,
    freeze = "";
  for (let i = 1; i <= weeks.size + 1; i++) {
    const w = wk.minus({ weeks: i });
    if (weeks.has(w.toISODate())) streak++;
    else if (
      freeze !== period(w.toJSDate()).key &&
      weeks.has(w.minus({ weeks: 1 }).toISODate())
    )
      freeze = period(w.toJSDate()).key;
    else break;
  }
  const ref = await get(db, "ref:" + owner);
  if (
    ref &&
    ["active", "qualified"].includes(ref.state) &&
    [1, 3].includes(visits.length)
  ) {
    const inviter = data(ref).inviter;
    const milestone = "referral:" + owner + ":" + visits.length;
    const existing = await get(db, milestone);
    if (!existing || existing.state === "void") {
      const lotId = "invite:" + s.id;
      await award(db, actor, inviter, lotId, 30000, "دعوت موفق");
      const awardData = { lotId, share: s.id };
      if (existing)
        await revise(db, existing, existing.version, "active", awardData);
      else await add(db, "referralAward", inviter, awardData, milestone);
      if (visits.length === 1) {
        await add(
          db,
          "minutes",
          owner,
          { amount: 20, title: "هدیه دعوت" },
          "welcome:" + s.id,
        );
        const count = await db.document.count({
          where: { kind: "referral", state: "qualified", data: ref.data },
        });
        await revise(db, ref, ref.version, "qualified");
        if (count === 4 || count === 9)
          await add(
            db,
            count === 4 ? "minutes" : "badge",
            inviter,
            { amount: count === 4 ? 60 : 1, title: "دعوت دوستان" },
            "milestone:" + s.id,
          );
      }
    }
  }
  const rules = await db.document.findMany({
    where: {
      kind: "rule",
      state: "active",
      at: { lte: s.at },
      until: { gt: s.at },
    },
    orderBy: { at: "asc" },
  });
  const audiences = new Set(["همه", visits.length === 1 ? "تازه" : "بازگشتی"]);
  if (size > 1) audiences.add("گروهی");
  if (data(await get(db, "student:" + owner)).verified) audiences.add("دانشجو");
  let awarded = false;
  for (const r of rules) {
    const d = data(r),
      n = d.threshold;
    const groupPart =
      d.event === "group" &&
      index > 0 &&
      (await get(db, "group:" + s.invoice + ":" + r.id));
    if (d.event === "group" && index > 0 && !groupPart) continue;
    if (
      (awarded && !d.stack) ||
      (!d.stock && !groupPart) ||
      !d.days.includes((now.weekday + 1) % 7) ||
      !audiences.has(d.audience)
    )
      continue;
    if (d.event !== "noon" && (now.hour < d.from || now.hour >= d.to)) continue;
    const old = await db.document.findMany({
      where: {
        owner,
        state: { in: ["active", "used"] },
        id: { startsWith: "mission:" },
        kind: d.kind,
      },
    });
    if (
      old.some(
        (x) =>
          data(x).rule === r.id &&
          (x.at > now.minus({ days: d.cooldown }).toJSDate() ||
            ["games", "online", "streak", "visit", "return"].includes(
              d.event,
            ) ||
            (d.event === "week" && x.at >= wk.toJSDate())),
      )
    )
      continue;
    let amount = d.amount;
    let overlap = 0;
    if (d.event === "noon") {
      const end = session.endedAt || s.at,
        pauses = await db.sessionPause.findMany({
          where: { sessionId: session.id },
        });
      for (
        let date = local(session.startedAt).startOf("day");
        +date < +end;
        date = date.plus({ days: 1 })
      ) {
        const windowStart = +date.plus({ hours: d.from }),
          windowEnd = +date.plus({ hours: d.to });
        overlap +=
          capacity(
            [[windowStart, windowEnd]],
            [],
            [
              {
                interval: [+session.startedAt, +end],
                pauses: pauses.map((p) => [+p.pausedAt, +(p.resumedAt || end)]),
              },
            ],
            0,
          ).used * 3600000;
      }
    }
    const qualifies: Record<string, boolean> = {
      visit: visits.length === n,
      return:
        visits.length === n &&
        visits[0].at >= now.minus({ days: d.window }).toJSDate(),
      week: visits.filter((x) => x.at >= wk.toJSDate()).length === n,
      group: size >= n,
      games: new Set(visits.map((v) => v.game).filter(Boolean)).size >= n,
      online: session.reservation?.source === "online",
      streak: streak >= n,
      noon: overlap > 0,
    };
    if (!qualifies[d.event]) continue;
    if (d.event === "group") {
      if (!index) {
        if (d.kind === "coins" && amount > d.budget) continue;
        await add(
          db,
          "group",
          actor,
          { size, amount },
          "group:" + s.invoice + ":" + r.id,
        );
      }
      amount = allocate(amount, Array(size).fill(1))[index];
    }
    if (d.event === "noon")
      amount = Math.floor(
        (num(s.net) / 10000) *
          Math.min(1, overlap / Math.max(1, session.durationMinutes * 60000)) *
          (amount - 1),
      );
    if (!amount || (d.kind === "coins" && amount > d.budget)) continue;
    const id = "mission:" + s.id + ":" + r.id;
    await add(
      db,
      d.kind,
      owner,
      {
        rule: r.id,
        title: d.title,
        amount,
        coins: d.kind === "coins" ? amount : 0,
      },
      id,
      s.at,
      d.kind === "minutes"
        ? now.plus({ days: d.window }).toJSDate()
        : undefined,
    );
    if (d.event === "streak" && n === 12 && d.kind === "minutes")
      await add(
        db,
        "badge",
        owner,
        { rule: r.id, title: d.title },
        id + ":badge",
        s.at,
      );
    if (d.kind === "coins")
      await award(db, actor, owner, id, amount, d.title, d.guaranteed === true);
    await revise(db, r, r.version, "active", {
      ...d,
      stock: d.stock - (groupPart ? 0 : 1),
      budget: d.budget - (d.kind === "coins" ? amount : 0),
    });
    awarded = true;
  }
}
export async function orderDecision(db: DB, a: Actor, p: Input) {
  const r = await get(db, str(p.id)),
    d = data(r);
  check(
    r?.kind === "order" && r.state === "active",
    "درخواست بسته شده است",
    409,
  );
  if (a.role !== "manager" && a.role !== "worker") {
    role(a, "customer");
    check(r.owner === a.id && p.cancel, "دسترسی ندارید", 403);
  }
  await revise(db, r, p.version, p.cancel ? "canceled" : "fulfilled");
  if (p.cancel) {
    const item = await db.document.findUniqueOrThrow({ where: { id: d.item } });
    await revise(db, item, item.version, item.state, {
      ...data(item),
      stock: data(item).stock + 1,
    });
    const uses = await db.document.findMany({
      where: { kind: "use", owner: r.owner, id: { startsWith: r.id + ":" } },
    });
    for (const u of uses)
      await db.promoLot.update({
        where: { id: data(u).lot },
        data: { balance: { increment: data(u).take } },
      });
    await post(db, a.id, r.id, "cancel", "لغو جایزه", {
      ["promo:" + r.owner]: -d.amount,
      redemption: d.amount,
    });
  }
}
