import {
  DB,
  add,
  check,
  data,
  day,
  get,
  local,
  num,
  notify,
  period,
  post,
  revise,
  policy,
  ratio,
} from "./core";
import { drain } from "./growth";
import { budget, award } from "./club";
// No SMS or bank adapter. Service notices go only to the owner's inbox.
export async function maintain(db: DB, actor: string, now = new Date()) {
  const t = local(now);
  let expired = 0,
    warnings = 0,
    released = 0,
    waiting = 0;
  const lots = await db.promoLot.findMany({
    where: {
      expires: { lt: t.plus({ days: 3 }).toJSDate() },
      balance: { gt: 0 },
    },
    orderBy: { expires: "asc" },
  });
  for (const x of lots) {
    const n = num(x.balance);
    if (x.expires > now) {
      await notify(
        db,
        "expiry:" + x.id,
        x.owner,
        "انقضای نزدیک " +
          n.toLocaleString("fa-IR") +
          " تومان سکه در " +
          x.expires.toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran" }),
      );
      warnings++;
      continue;
    }
    await db.promoLot.update({ where: { id: x.id }, data: { balance: 0 } });
    await post(
      db,
      actor,
      x.id,
      "expiry",
      "پایان مهلت سکه",
      { ["promo:" + x.owner]: n, rewardExpired: -n },
      x.expires,
    );
    expired += n;
  }
  const queued = await db.document.findMany({
    where: { kind: "unfunded", state: "active" },
    orderBy: { at: "asc" },
  });
  for (const r of queued) {
    const d = data(r);
    if (d.value > (await budget(db, now)).headroom) continue;
    await award(db, actor, r.owner, d.lotId, d.value, d.reason);
    await revise(db, r, r.version, "issued");
    released += d.value;
  }
  const wait = await db.document.findMany({
    where: { kind: "waitlist", state: "active", at: { gte: now } },
  });
  for (const r of wait) {
    const deviceId = data(r).device;
    if (await db.reservationSlot.count({ where: { deviceId, startsAt: r.at } }))
      continue;
    if (
      await db.document.count({
        where: {
          OR: [{ kind: "holiday" }, { kind: "outage", owner: deviceId }],
          at: { lte: r.at },
          until: { gt: r.at },
        },
      })
    )
      continue;
    await notify(
      db,
      "waiting:" + r.id,
      r.owner,
      "زمان درخواستی " +
        data(r).title +
        " خالی است. پیش از رزرو دوباره بررسی کنید.",
    );
    await revise(db, r, r.version, "notified");
    waiting++;
  }
  for (const r of await db.reservation.findMany({
    where: {
      status: "confirmed",
      customerId: { not: null },
      scheduledFor: { gt: now, lte: t.plus({ hours: 24 }).toJSDate() },
    },
  })) {
    await notify(
      db,
      "reminder:" + r.id,
      r.customerId!,
      "یادآوری رزرو " +
        (r.code || "") +
        " در " +
        r.scheduledFor.toLocaleString("fa-IR", { timeZone: "Asia/Tehran" }),
    );
  }
  return { expired, warnings, released, waiting, ...(await drain(db, now)) };
}
export async function evaluateCampaign(db: DB, id: string, now = new Date()) {
  const campaign = await get(db, id),
    rules = data(campaign);
  const jobs = await db.job.findMany({
    where: { kind: "marketing", id: { startsWith: id + ":" } },
  });
  const results = {
    control: { size: 0, converted: 0, net: 0 },
    sent: { size: 0, converted: 0, net: 0 },
  };
  for (const job of jobs) {
    if (job.state !== "sent" && job.state !== "control") continue;
    const from = job.sent || job.due,
      to = local(from)
        .plus({ days: rules.window || 7 })
        .toJSDate();
    if (to > now) continue;
    const bucket = results[job.state];
    bucket.size++;
    const visits = await db.saleShare.findMany({
      where: { member: job.owner, at: { gte: from, lt: to }, net: { gt: 0 } },
    });
    if (visits.length) bucket.converted++;
    bucket.net +=
      visits.reduce((s, v) => s + num(v.net) - num(v.reward), 0) -
      (job.state === "sent" ? rules.cost : 0);
  }
  const { sent, control } = results;
  return {
    ...results,
    increment:
      control.size >= 30 && sent.size >= 30
        ? sent.net - ratio(control.net, sent.size, control.size)
        : null,
  };
}
