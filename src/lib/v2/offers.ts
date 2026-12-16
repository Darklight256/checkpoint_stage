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
  ratio,
  role,
  str,
  digest,
  revise,
  notify,
  wallet,
  policy,
} from "./core";
import { randomUUID } from "node:crypto";
export async function offers(db: DB, a: Actor, action: string, p: Input) {
  if (action === "buy") {
    role(a, "customer");
    const item = await get(db, str(p.id)),
      d = data(item);
    check(
      item?.kind === "pass" &&
        item.state === "active" &&
        item.at <= new Date() &&
        item.until &&
        item.until > new Date() &&
        d.stock > 0,
      "اشتراک در دسترس نیست",
    );
    if (d.type === "دانشجویی")
      check(
        data(await get(db, "student:" + a.id)).verified,
        "تأیید دانشجویی لازم است",
      );
    if (d.type === "گروهی")
      check(
        (await db.document.findMany({ where: { kind: "team" } })).some((t) =>
          data(t).members.includes(a.id),
        ),
        "عضویت تیم لازم است",
      );
    check(
      p.confirm === true && num(p.price, 1) === d.price,
      "قیمت را تأیید کنید",
      409,
    );
    await revise(db, item, p.version, "active", { ...d, stock: d.stock - 1 });
    const ticket = await add(
      db,
      "ticket",
      a.id,
      { ...d, plan: item.id, remaining: d.minutes, used: 0 },
      undefined,
      new Date(),
      local().plus({ days: d.days }).toJSDate(),
    );
    await wallet(
      db,
      a.id,
      a.id,
      -d.price,
      ticket.id,
      "خرید اشتراک " + d.title,
      "deferred:" + ticket.id,
    );
    return ticket;
  }
  if (action === "goal") {
    role(a, "customer");
    const team = await get(db, str(p.id));
    check(team?.kind === "team" && team.owner === a.id, "فقط کاپیتان", 403);
    return revise(db, team, p.version, "active", {
      ...data(team),
      goal: num(p.goal, 1),
    });
  }
  role(a, "manager");
  if (action === "student") {
    const owner = str(p.owner);
    check(await get(db, "member:" + owner), "عضو نامعتبر");
    const r = await get(db, "student:" + owner),
      value = { verified: p.verified === true, reason: str(p.reason) };
    if (r) return revise(db, r, r.version, "active", value);
    return add(db, "student", owner, value, "student:" + owner);
  }
  if (action === "league")
    return add(db, "league", a.id, { title: str(p.title) });
  if (action === "fixture") {
    const home = await get(db, str(p.home)),
      away = await get(db, str(p.away)),
      league = await get(db, str(p.league));
    check(
      home?.kind === "team" &&
        away?.kind === "team" &&
        home.id !== away.id &&
        league?.kind === "league",
      "تیم‌ها یا لیگ نامعتبرند",
    );
    return add(
      db,
      "fixture",
      a.id,
      {
        league: league.id,
        title:
          data(league).title +
          " • " +
          data(home).title +
          " و " +
          data(away).title,
        home: home.id,
        away: away.id,
      },
      undefined,
      day(p.date).toJSDate(),
    );
  }
  if (action === "result") {
    const fixture = await get(db, str(p.id)),
      d = data(fixture);
    check(
      fixture?.kind === "fixture" &&
        fixture.state === "active" &&
        fixture.at <= new Date(),
      "مسابقه معتبر نیست",
    );
    const home = num(p.home, 0, 1000),
      away = num(p.away, 0, 1000);
    await revise(db, fixture, p.version, "finished", {
      ...d,
      homeScore: home,
      awayScore: away,
    });
    if (home !== away) {
      const winner = await get(db, home > away ? d.home : d.away);
      for (const owner of data(winner).members)
        await add(
          db,
          "badge",
          owner,
          { title: "پیروزی " + d.title, amount: 1 },
          "win:" + fixture.id + ":" + owner,
        );
    }
    return;
  }
  const start = day(p.start),
    end = day(p.end);
  check(start < end && end > local(), "بازه معتبر لازم است");
  const title = str(p.title),
    stock = num(p.stock, 1);
  if (action === "pass") {
    const type = str(p.type);
    check(["دانشجویی", "ماهانه", "گروهی"].includes(type));
    const value = {
      title,
      type,
      stock,
      price: num(p.price, 1),
      minutes: num(p.minutes, 1, 1000000),
      days: num(p.days, 1, 3650),
    };
    return add(
      db,
      "pass",
      a.id,
      value,
      undefined,
      start.toJSDate(),
      end.toJSDate(),
    );
  }
  check(action === "offer");
  const from = num(p.from, 0, 23),
    to = num(p.to, 1, 24);
  check(from < to);
  return add(
    db,
    "offer",
    a.id,
    {
      title,
      stock,
      from,
      to,
      student: p.student === true,
      rate: num(p.rate, 1, 10000),
    },
    undefined,
    start.toJSDate(),
    end.toJSDate(),
  );
}
export async function benefit(
  db: DB,
  owner: string,
  p: Input,
  price: number,
  minutes: number,
  start: Date,
) {
  if (!p.benefit) return null;
  const d = await get(db, str(p.benefit)),
    v = data(d);
  check(
    d &&
      d.state === "active" &&
      d.at <= new Date() &&
      (!d.until || d.until > new Date()),
    "مزیت فعال نیست",
  );
  if (d.kind === "offer") {
    const t = local(start);
    check(
      d.at <= start &&
        v.stock > 0 &&
        t.hour >= v.from &&
        t.hour < v.to &&
        (!v.student || data(await get(db, "student:" + owner)).verified),
      "شرایط پیشنهاد برقرار نیست",
    );
    return {
      id: d.id,
      version: d.version,
      kind: d.kind,
      discount: ratio(price, v.rate),
      units: 1,
      value: 0,
    };
  }
  check(
    ["minutes", "ticket"].includes(d.kind) &&
      d.owner === owner &&
      minutes > 0 &&
      start >= d.at,
    "اعتبار زمانی قابل استفاده نیست",
  );
  const units = Math.min(minutes, v.remaining ?? v.amount);
  const value =
    d.kind === "ticket"
      ? ratio(v.price, v.used + units, v.minutes) -
        ratio(v.price, v.used, v.minutes)
      : 0;
  return {
    id: d.id,
    version: d.version,
    kind: d.kind,
    discount: ratio(price, units, minutes),
    units,
    value,
  };
}
export async function consume(
  db: DB,
  a: Actor,
  b: NonNullable<Awaited<ReturnType<typeof benefit>>>,
  invoice: string,
) {
  const d = await db.document.findUniqueOrThrow({ where: { id: b.id } }),
    v = data(d);
  if (b.kind === "offer") v.stock--;
  else {
    v.remaining = (v.remaining ?? v.amount) - b.units;
    v.used = (v.used || 0) + b.units;
  }
  await revise(
    db,
    d,
    b.version,
    v.remaining === 0 || (b.kind === "offer" && v.stock === 0)
      ? "used"
      : "active",
    v,
  );
  await add(db, "usage", d.owner, { ...b, invoice }, "usage:" + invoice);
  if (b.value)
    await post(db, a.id, invoice, "consume", "مصرف اشتراک", {
      ["deferred:" + b.id]: b.value,
      "sales:subscription": -b.value,
    });
}
