import { combos, extension } from "./hall";
import { groupAction, rosterForPayment } from "./groups";
import { benefit, consume } from "./offers";
import { randomBytes } from "crypto";
import { invoiceRemaining } from "../invoice-balance";
import { priceSession } from "../session-pricing";
import {
  DB,
  Actor,
  Input,
  post,
  add,
  check,
  data,
  digest,
  enabled,
  get,
  json,
  local,
  notify,
  num,
  period,
  policy,
  ratio,
  allocate,
  revise,
  role,
  str,
  wallet,
  balance,
} from "./core";
import { missions } from "./missions";

export const levels = [
  "تازه‌کار",
  "برنزی",
  "نقره‌ای",
  "طلایی",
  "پلاتینی",
  "افسانه‌ای",
];
export async function summary(db: DB, owner: string, now = new Date()) {
  const cfg = await policy(db, now),
    gte = local(now).minus({ days: cfg.window }).toJSDate();
  const lots = await db.promoLot.findMany({
    where: { owner, expires: { gt: now }, balance: { gt: 0 } },
    orderBy: [{ expires: "asc" }, { id: "asc" }],
  });
  const spend = num(
    (
      await db.saleShare.aggregate({
        where: { member: owner, at: { gt: gte, lte: now } },
        _sum: { net: true },
      })
    )._sum.net ?? 0,
  );
  const extra = await db.document.findMany({
    where: { kind: "xp", owner, state: "active", at: { gt: gte, lte: now } },
  });
  const xp =
    Math.floor(spend / 10000) + extra.reduce((n, r) => n + data(r).amount, 0);
  const tier = cfg.tiers.filter((t) => xp >= t).length - 1;
  const c = await db.customer.findUniqueOrThrow({ where: { id: owner } });
  return {
    paid: c.walletBalance,
    promo: lots.reduce((s, l) => s + num(l.balance), 0),
    lots,
    xp,
    tier: levels[tier],
    perks: {
      birthday: cfg.birthday[tier],
      advanceDays: cfg.advanceDays[tier],
      priority: cfg.priority[tier],
      guests: cfg.guests[tier],
      entries: cfg.entries[tier],
    },
    next: cfg.tiers[tier + 1],
    rate: cfg.rates[tier],
    spend,
  };
}
export async function budget(db: DB, now = new Date()) {
  const cfg = await policy(db, now),
    { start, end } = period(now),
    range = { gte: start, lt: end };
  const sales = -(await balance(db, "sales:game", range)),
    issued = await balance(db, "reward", range),
    limit = ratio(Math.max(0, sales), cfg.budget);
  const outstanding = num(
    (
      await db.promoLot.aggregate({
        where: { expires: { gt: now } },
        _sum: { balance: true },
      })
    )._sum.balance ?? 0,
  );
  // Reserve the entire unspent budget even for rules starting later this month.
  const holds = await db.document.findMany({
    where: {
      kind: "rule",
      state: "active",
      at: { lt: end },
      until: { gt: now },
    },
  });
  const reserved = holds
    .map(data)
    .reduce((sum, d) => sum + (d.guaranteed ? num(d.budget, 0) : 0), 0);
  return {
    sales,
    reserved,
    issued,
    limit,
    outstanding,
    headroom: Math.max(0, limit - issued - reserved),
    redeemed: -(await balance(db, "redemption", range)),
  };
}
export async function award(
  db: DB,
  actor: string,
  owner: string,
  id: string,
  value: number,
  reason: string,
  reserved = false,
) {
  if (!value) return;
  const cfg = await policy(db);
  if (!reserved && value > (await budget(db)).headroom) {
    await add(
      db,
      "unfunded",
      owner,
      { value, reason, lotId: id },
      "pending:" + id,
    );
    return;
  }
  const expires = local().plus({ days: cfg.expiry }).toJSDate();
  await db.promoLot.create({
    data: { id, owner, face: value, balance: value, expires },
  });
  await post(
    db,
    actor,
    id,
    "issue",
    reason,
    { reward: value, ["promo:" + owner]: -value },
    new Date(),
    cfg.id,
  );
  await notify(
    db,
    id,
    owner,
    reason + " • " + value.toLocaleString("fa-IR") + " تومان",
  );
}
export async function spend(
  db: DB,
  actor: string,
  owner: string,
  amount: number,
  source: string,
) {
  let left = num(amount, 1);
  const { lots, promo } = await summary(db, owner);
  check(left <= promo, "سکه کافی نیست", 409);
  for (const lot of lots) {
    const take = Math.min(num(lot.balance), left);
    const r = await db.promoLot.updateMany({
      where: {
        id: lot.id,
        balance: { gte: take },
        expires: { gt: new Date() },
      },
      data: { balance: { decrement: take } },
    });
    check(r.count, "اعتبار منقضی یا مصرف شده است", 409);
    await add(
      db,
      "use",
      owner,
      { source, lot: lot.id, take },
      source + ":" + lot.id,
    );
    left -= take;
    if (!left) break;
  }
  await post(db, actor, source, "redeem", "مصرف سکه", {
    ["promo:" + owner]: amount,
    redemption: -amount,
  });
}
async function invoice(db: DB, id: string) {
  const row = await db.invoice.findUnique({
    where: { id },
    include: {
      payments: { where: { status: "completed" } },
      session: { include: { players: true, reservation: true } },
    },
  });
  check(row && row.session.status === "ended", "فاکتور پایان‌یافته لازم است");
  return row;
}
export async function quote(db: DB, p: Input) {
  const inv = await invoice(db, str(p.invoiceId)),
    due = num(invoiceRemaining(inv), 1);
  const token = await get(db, "qr:" + digest(str(p.token)));
  check(
    token?.state === "active" && token.until && token.until > new Date(),
    "کد عضویت معتبر نیست",
    409,
  );
  const member = token.owner,
    profile = await summary(db, member),
    cfg = await policy(db);
  const eligible = Math.max(0, inv.totalAmount - inv.session.menuTotal);
  const b = await benefit(
    db,
    member,
    p,
    eligible,
    inv.session.billedMinutes,
    inv.session.startedAt,
  );
  check(
    !b || (b.discount <= due && b.discount > 0),
    "مانده کمتر از ارزش مزیت است",
  );
  const remaining = due - (b?.discount || 0);
  const limit = b
    ? 0
    : Math.min(
        due,
        profile.promo,
        Math.floor((eligible * cfg.cap) / 10000),
        data(token).promo,
      );
  const credit = Math.min(remaining, profile.paid, data(token).paid);
  const group = await rosterForPayment(
    db,
    inv.session.reservationId,
    member,
    inv.session.numberOfPlayers,
  );
  const terms = {
    rosterVersion: group?.row.version,
    b,
    invoiceId: inv.id,
    token: token.id,
    due,
    limit,
    credit,
    rate: profile.rate,
    version: cfg.id,
  };
  return {
    group: group ? { title: group.title, count: group.count } : null,
    due: remaining,
    benefit: b,
    limit,
    credit,
    tier: profile.tier,
    expires: token.until,
    hash: digest(json(terms)),
  };
}
export async function settle(db: DB, a: Actor, p: Input) {
  role(a, "worker", "manager", "operator");
  const q = await quote(db, p);
  check(
    q.hash === p.hash && p.price === undefined,
    "استعلام تغییر کرده است",
    409,
  );
  const inv = await invoice(db, str(p.invoiceId)),
    id = inv.id;
  const token = await db.document.findUniqueOrThrow({
    where: { id: "qr:" + digest(str(p.token)) },
  });
  const owner = token.owner,
    promo = num(p.promo ?? 0, 0, q.limit),
    paid = num(p.paid ?? 0, 0, Math.min(q.credit, q.due - promo));
  const cash = q.due - promo - paid;
  check(num(p.cash, 0) === cash, "باقیمانده با فاکتور سازگار نیست", 409);
  await revise(db, token, 1, "used");
  if (q.benefit) await consume(db, a, q.benefit, id);
  if (promo) await spend(db, a.id, owner, promo, id);
  if (paid) await wallet(db, a.id, owner, -paid, id, "تسویه بازی", "clearing");
  for (const [method, amount] of Object.entries({
    promo,
    wallet: paid,
    cash,
    benefit: q.benefit?.discount || 0,
  })) {
    if (amount)
      await db.payment.create({
        data: {
          method,
          amount,
          sessionId: inv.sessionId,
          invoiceId: id,
          customerId: owner,
          createdById: a.id,
        },
      });
  }
  await db.invoice.update({
    where: { id },
    data: {
      paidAmount: { increment: q.due + (q.benefit?.discount || 0) },
      status: "paid",
    },
  });
  const parts = Array.isArray(p.parts) ? (p.parts as Input[]) : [];
  const players: string[] = [],
    weights: number[] = [];
  const mode = str(p.mode || "equal");
  check(
    ["manual", "equal", "percentage"].includes(mode) &&
      parts.length <= inv.session.numberOfPlayers,
  );
  if (p.team === true) {
    const group = await rosterForPayment(
      db,
      inv.session.reservationId,
      owner,
      inv.session.numberOfPlayers,
    );
    check(
      group && mode === "equal" && !parts.length,
      "فهرست تیم تغییر کرده یا سهم دستی وارد شده است",
      409,
    );
    players.push(...group.members);
    weights.push(...group.members.map(() => 1));
    await revise(db, group.row, group.row.version, "settled", {
      ...data(group.row),
      invoice: id,
    });
  }
  for (const part of parts) {
    const d = await get(db, "qr:" + digest(str(part.token)));
    check(
      d &&
        d.until &&
        d.until > new Date() &&
        (d.id === token.id || d.state === "active") &&
        !players.includes(d.owner),
      "تأیید بازیکن معتبر نیست",
    );
    if (d.id !== token.id) await revise(db, d, 1, "used");
    players.push(d.owner);
    weights.push(mode === "equal" ? 1 : num(part.weight, 1));
  }
  if (!players.length) {
    players.push(owner);
    weights.push(1);
  }
  const eligible = Math.max(
    0,
    inv.totalAmount -
      inv.session.menuTotal -
      promo -
      (q.benefit?.discount || 0),
  );
  if (mode !== "equal")
    check(
      weights.reduce((s, w) => s + w, 0) ===
        (mode === "percentage" ? 100 : eligible),
      "جمع سهم‌ها درست نیست",
    );
  const shares = allocate(eligible, weights);
  for (const [i, customerId] of players.entries()) {
    const split = {
      shareAmount: shares[i],
      shareType: mode,
      sharePercent: mode === "percentage" ? weights[i] : 0,
    };
    await db.sessionPlayer.upsert({
      where: { sessionId_customerId: { sessionId: inv.sessionId, customerId } },
      create: { customerId, sessionId: inv.sessionId, ...split },
      update: split,
    });
  }
  await recognize(
    db,
    id,
    a.id,
    players,
    weights,
    p.game ? str(p.game) : undefined,
  );
  return { id, status: "paid", due: 0, tier: q.tier, promo, paid };
}
// All settlement paths share the invoice key. A customer selected by staff alone is not consent.
export async function recognize(
  db: DB,
  id: string,
  actor: string,
  players: string[] = [],
  weights: number[] = [],
  game?: string,
) {
  if (!enabled() || (await get(db, "sale:" + id))) return;
  const inv = await invoice(db, id);
  if (inv.status !== "paid" || inv.session.reservation?.depositIsTest) return;
  const cfg = await policy(db),
    lines: Record<string, number> = { deposit: inv.depositApplied };
  let promo = 0;
  for (const pay of inv.payments) {
    const key = ["promo", "benefit"].includes(pay.method)
      ? "redemption"
      : pay.method === "wallet"
        ? "clearing"
        : pay.method === "cash"
          ? "cash"
          : "bank";
    lines[key] = (lines[key] || 0) + pay.amount;
    if (key === "redemption") promo += pay.amount;
  }
  const buffet = Math.min(inv.totalAmount, inv.session.menuTotal),
    net = inv.totalAmount - buffet - promo;
  lines["sales:game"] = -net;
  lines["sales:buffet"] = -buffet;
  lines.redemption = 0;
  if (inv.totalAmount > promo)
    await post(
      db,
      actor,
      id,
      "sale",
      "تسویه " + inv.code,
      lines,
      new Date(),
      cfg.id,
    );
  let cogs: number | null = 0;
  const orders = await db.menuOrder.findMany({
    where: { sessionId: inv.sessionId },
  });
  for (const order of orders) {
    const last = await db.document.findFirst({
      where: {
        owner: order.menuItemId,
        kind: "stock",
        at: { lte: order.createdAt },
      },
      orderBy: { at: "desc" },
    });
    if (!last) {
      cogs = null;
      break;
    }
    cogs += ratio(data(last).amount, order.quantity, data(last).qty);
  }
  if (cogs)
    await post(db, actor, id, "cogs", "بهای کالای فروش‌رفته", {
      cogs,
      inventory: -cogs,
    });
  const rota = await db.document.findFirst({
    where: {
      kind: "rota",
      at: { lte: inv.session.startedAt },
      until: { gt: inv.session.startedAt },
    },
    orderBy: { id: "asc" },
  });
  await add(
    db,
    "sale",
    actor,
    {
      net,
      buffet,
      promo,
      cogs,
      refunded: 0,
      game,
      worker: rota?.owner || inv.session.createdById,
      attribution: rota?.id || "creator",
      tariff: inv.session.tariffId,
    },
    "sale:" + id,
  );
  if (!players.length) {
    const payers = [
      ...new Set(
        inv.payments.map((p) => p.customerId).filter((x): x is string => !!x),
      ),
    ];
    if (
      payers.length === 1 &&
      data(await get(db, "member:" + payers[0])).consent
    ) {
      players = payers;
      weights = [1];
    }
  }
  if (!players.length || !net) return;
  const shares = allocate(net, weights);
  for (const [i, member] of players.entries()) {
    const before = await summary(db, member),
      amount = shares[i],
      reward = ratio(amount, before.rate);
    if (!amount) continue;
    const share = await db.saleShare.create({
      data: {
        member,
        invoice: id,
        original: amount,
        net: amount,
        rate: before.rate,
        reward,
        policy: cfg.id,
        game,
      },
    });
    await award(db, actor, member, share.id, reward, "بازگشت خرید " + inv.code);
    const after = await summary(db, member);
    if (before.tier !== after.tier)
      await notify(db, "tier:" + share.id, member, "سطح تازه " + after.tier);
    await missions(db, actor, share, players.length, i, inv.session);
  }
}
export async function claw(
  db: DB,
  actor: string,
  source: string,
  lotId: string,
  amount: number,
  reason: string,
) {
  const lot = await db.promoLot.findUnique({ where: { id: lotId } });
  if (!lot) {
    const pending = await get(db, "pending:" + lotId);
    if (pending?.kind === "unfunded") {
      const d = data(pending);
      d.value = Math.max(0, d.value - amount);
      await revise(
        db,
        pending,
        pending.version,
        d.value ? "active" : "void",
        d,
      );
    }
    return;
  }
  const take = Math.min(amount, num(lot.balance));
  if (take) {
    await db.promoLot.update({
      where: { id: lot.id },
      data: { balance: { decrement: take } },
    });
    const orig = await db.journalEntry.findUnique({
      where: { source_action: { source: lotId, action: "issue" } },
    });
    await post(
      db,
      actor,
      source,
      "reverse:" + lotId,
      reason,
      { reward: -take, ["promo:" + lot.owner]: take },
      new Date(),
      orig?.policy,
      orig?.id,
    );
  }
  const expired = await db.journalLine.aggregate({
    where: {
      entry: { source: lotId, action: "expiry" },
      account: "promo:" + lot.owner,
    },
    _sum: { amount: true },
  });
  const shortage = Math.max(0, amount - take - num(expired._sum.amount ?? 0));
  if (shortage)
    await add(db, "shortfall", lot.owner, { source, amount: shortage, reason });
}
export async function refund(db: DB, a: Actor, p: Input) {
  role(a, "manager");
  const id = str(p.invoiceId),
    sale = await get(db, "sale:" + id),
    reason = str(p.reason);
  check(sale, "فروش موجود نیست");
  const d = data(sale),
    amount = num(p.amount, 1, d.net - d.refunded);
  d.refunded += amount;
  await revise(
    db,
    sale,
    p.version,
    d.refunded === d.net ? "refunded" : "active",
    d,
  );
  const original = await db.journalEntry.findUniqueOrThrow({
    where: { source_action: { source: id, action: "sale" } },
  });
  const rev = await post(
    db,
    a.id,
    id,
    "refund:" + sale.version,
    reason,
    { "sales:game": amount, [p.source === "cash" ? "cash" : "bank"]: -amount },
    new Date(),
    original.policy,
    original.id,
  );
  const rows = await db.saleShare.findMany({
    where: { invoice: id },
    orderBy: { id: "asc" },
  });
  if (rows.length) {
    const nets = allocate(
      d.net - d.refunded,
      rows.map((r) => num(r.original)),
    );
    for (const [i, r] of rows.entries()) {
      const reward = ratio(nets[i], r.rate);
      await db.saleShare.update({
        where: { id: r.id },
        data: { net: nets[i], reward },
      });
      await claw(db, a.id, rev.id, r.id, num(r.reward) - reward, reason);
      const missions = await db.document.findMany({
        where: {
          id: { startsWith: "mission:" + r.id + ":" },
          state: { in: ["active", "used"] },
        },
      });
      if (nets[i]) {
        for (const m of missions.filter((x) => x.kind === "xp")) {
          const v = data(m),
            original = v.original ?? v.amount;
          await revise(db, m, m.version, "active", {
            ...v,
            original,
            amount: Math.floor((original * nets[i]) / num(r.original)),
          });
        }
      } else {
        const ref = await get(db, "ref:" + r.member);
        if (ref) {
          for (const count of [1, 3]) {
            const milestone = await get(
              db,
              "referral:" + r.member + ":" + count,
            );
            const remaining = await db.saleShare.count({
              where: { member: r.member, net: { gt: 0 } },
            });
            if (
              !milestone ||
              milestone.state !== "active" ||
              remaining >= count
            )
              continue;
            await claw(db, a.id, rev.id, data(milestone).lotId, 30000, reason);
            await revise(db, milestone, milestone.version, "void");
            if (count === 1) {
              await revise(db, ref, ref.version, "active");
              for (const prefix of ["welcome:", "milestone:"]) {
                const gift = await get(db, prefix + data(milestone).share);
                if (!gift) continue;
                if (data(gift).used)
                  await add(db, "shortfall", gift.owner, {
                    reason,
                    minutes: data(gift).used,
                    source: id,
                  });
                await revise(db, gift, gift.version, "void");
              }
            }
          }
        }
        for (const m of missions) {
          if (m.kind === "minutes" && data(m).used)
            await add(db, "shortfall", m.owner, {
              source: id,
              reason,
              minutes: data(m).used,
            });
          if (data(m).coins)
            await claw(db, a.id, rev.id, m.id, data(m).coins, reason);
          await revise(db, m, m.version, "void");
        }
      }
    }
  }
  return d;
}
export async function customer(db: DB, a: Actor, action: string, p: Input) {
  role(a, "customer");
  const id = a.id,
    mid = "member:" + id,
    m = await get(db, mid);
  if (action === "join") {
    const consent = {
      consent: true,
      marketing: p.marketing === true,
      public: p.public === true,
      alias: str(p.alias || "بازیکن", 40),
    };
    check(!/\p{N}/u.test(consent.alias), "نام نمایشی بدون شماره وارد کنید");
    if (m) await revise(db, m, p.version, "active", consent);
    else await add(db, "member", id, consent, mid);
    await add(db, "consent", id, consent);
    return;
  }
  check(m, "ابتدا عضو شوید");
  if (["shareBooking", "joinBooking"].includes(action))
    return groupAction(db, id, action, p);
  if (action === "perk") {
    const type = str(p.type);
    check(type === "guests" || type === "entries", "مزیت نامعتبر");
    const profile = await summary(db, id);
    const { key, start, end } = period();
    const count = await db.document.count({
      where: {
        kind: "service",
        owner: id,
        id: { startsWith: "perk:" + type + ":" },
        at: { gte: start, lt: end },
      },
    });
    check(count < profile.perks[type], "سهمیه ماه تمام شده است", 409);
    const title = type === "guests" ? "ثبت مهمان" : "ورود به مسابقه";
    return add(
      db,
      "service",
      id,
      { title: title + " • " + str(p.note, 80), type, tier: profile.tier },
      "perk:" + type + ":" + id + ":" + key + ":" + count,
      undefined,
      end,
    );
  }
  if (action === "qr") {
    const token = randomBytes(16).toString("hex"),
      until = new Date(Date.now() + 180000);
    await add(
      db,
      "qr",
      id,
      { promo: num(p.promo ?? 0, 0), paid: num(p.paid ?? 0, 0) },
      "qr:" + digest(token),
      new Date(),
      until,
    );
    return { token, until };
  }
  if (action === "feedback") {
    const score = num(p.score, 1, 5);
    const row = await add(db, "feedback", id, { score, text: str(p.text) });
    if (score <= 2)
      await add(db, "service", id, {
        title: "پیگیری نارضایتی مشتری",
        feedback: row.id,
      });
    return row;
  }
  if (action === "refer") {
    const recent = await db.customer.findUniqueOrThrow({
      where: { id },
      select: { createdAt: true },
    });
    check(
      recent.createdAt > local().minus({ days: 7 }).toJSDate(),
      "مهلت ثبت دعوت گذشته است",
    );
    const inviter = await get(db, "member:" + str(p.inviter));
    check(
      inviter &&
        inviter.owner !== id &&
        !(await db.saleShare.count({ where: { member: id } })),
      "دعوت معتبر نیست",
    );
    const count = await db.document.count({
      where: {
        kind: "referral",
        data: json({ inviter: inviter.owner }),
        at: { gte: local().minus({ hours: 1 }).toJSDate() },
      },
    });
    return add(
      db,
      "referral",
      id,
      { inviter: inviter.owner },
      "ref:" + id,
      new Date(),
      undefined,
      count >= 5 ? "flagged" : "active",
    );
  }
  if (action === "team") {
    check(!/\p{N}/u.test(str(p.title, 40)), "نام تیم بدون شماره وارد کنید");
    return add(db, "team", id, {
      title: str(p.title),
      members: [id],
      code: randomBytes(12).toString("hex"),
    });
  }
  if (action === "accept") {
    const t = await get(db, str(p.id)),
      d = data(t);
    check(
      t?.kind === "team" && d.code === p.code && !d.members.includes(id),
      "دعوت معتبر نیست",
    );
    await revise(db, t, t.version, "active", {
      ...d,
      members: [...d.members, id],
    });
    return;
  }
  if (action === "redeem") {
    const item = await get(db, str(p.id)),
      d = data(item);
    check(
      item?.kind === "shop" && item.state === "active" && d.stock > 0,
      "موجودی تمام شده است",
    );
    await revise(db, item, p.version, "active", { ...d, stock: d.stock - 1 });
    const order = await add(db, "order", id, {
      item: item.id,
      title: d.title,
      amount: d.price,
    });
    await spend(db, id, id, d.price, order.id);
    return order;
  }
  if (action === "station") {
    const sess = await db.session.findFirst({
      where: {
        deviceId: str(p.device),
        status: { in: ["paused", "active"] },
        players: { some: { customerId: id } },
      },
      include: { tariff: true, pauses: true, device: true },
    });
    check(sess, "نشست مرتبط پیدا نشد", 403);
    const price = priceSession({
      ...sess,
      deviceCategory: sess.device.category,
    });
    const extra = await extension(db, sess.id, id);
    if (p.extend) {
      check(
        extra && p.extend === extra.hash,
        "تمدید در دسترس نیست یا مبلغ تغییر کرده است",
        409,
      );
      await add(
        db,
        "service",
        id,
        {
          session: sess.id,
          title:
            "تمدید یک ساعت • " + extra.price.toLocaleString("fa-IR") + " تومان",
          station: sess.device.label,
          extension: extra,
        },
        "extension:" + sess.id + ":" + Number(extra.from) + ":" + str(p.nonce),
      );
    }
    if (p.request) {
      check(["کمک", "تمدید", "تقسیم", "منو"].includes(str(p.request)));
      if (p.request === "تمدید" && sess.reservationId)
        check(false, "مبلغ تمدید را ابتدا بررسی کنید");
      if (p.request === "تمدید")
        check(
          !(await db.reservation.count({
            where: {
              deviceId: sess.deviceId,
              status: { in: ["confirmed", "pending_payment", "pending"] },
              scheduledFor: { lt: new Date(Date.now() + 3600000) },
              endsAt: { gt: new Date() },
            },
          })),
          "تداخل با رزرو",
        );
      await add(db, "service", id, {
        session: sess.id,
        title: p.request,
        station: sess.device.label,
      });
    }
    return {
      session: sess.id,
      device: sess.deviceId,
      combos: await combos(db),
      extension: extra,
      minutes: price.durationMinutes,
      total: price.total,
      menu: await db.menuItem.findMany({
        where: { active: true, OR: [{ stock: null }, { stock: { gt: 0 } }] },
        select: { name: true, price: true },
      }),
    };
  }
  check(false, "عملیات نامعتبر");
}
