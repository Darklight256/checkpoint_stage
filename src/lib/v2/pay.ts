import { incentiveMetrics, baselineDraft } from "./incentives";
import { register } from "./finance";
import sharp from "sharp";
import {
  DB,
  Actor,
  Input,
  post,
  add,
  check,
  data,
  digest,
  get,
  json,
  notify,
  num,
  period,
  policy,
  ratio,
  revise,
  role,
  str,
  balance,
  day,
  digits,
  local,
} from "./core";
import { randomUUID } from "crypto";
export function accrual(base: number, days: number, day: number) {
  return ratio(num(base, 0), num(day, 0, days), num(days, 29, 31));
}
export function commission(
  sales: number,
  base: number,
  rates = [500, 800, 1000, 1200, 1500],
) {
  num(base, 1);
  const d = Math.max(0, num(sales) - base),
    ends = [10, 20, 30, 50].map((x) => ratio(base, x, 100));
  const parts = rates.map((rate, i) =>
    ratio(Math.max(0, Math.min(d, ends[i] ?? d) - (ends[i - 1] ?? 0)), rate),
  );
  return {
    parts,
    amount: parts.reduce((s, n) => s + n, 0),
    next: ends.find((x) => x > d),
  };
}
async function evidence(db: DB, owner: string, value: unknown) {
  const s = str(value, 2800000);
  check(
    /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(s),
    "تصویر رسید معتبر نیست",
  );
  const raw = Buffer.from(s.split(",")[1], "base64");
  check(
    raw.length <= 2000000 &&
      (raw.subarray(0, 3).toString("hex") === "ffd8ff" ||
        raw.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"),
    "نوع یا اندازه رسید معتبر نیست",
  );
  const bytes = await sharp(raw, { limitInputPixels: 16000000 })
    .rotate()
    .resize(1800, 1800, { fit: "inside", withoutEnlargement: true })
    .jpeg()
    .toBuffer()
    .catch(() => null);
  check(bytes, "تصویر خوانده نشد");
  return (
    await db.evidence.create({
      data: { owner, digest: digest(bytes), bytes },
      select: { id: true },
    })
  ).id;
}
export async function slip(db: DB, owner: string, when = new Date()) {
  const { start, end, key, days, jd } = period(when),
    cfg = await policy(db, start);
  const contracts = await db.document.findMany({
    where: { kind: "contract", owner, at: { lt: end } },
    orderBy: { at: "desc" },
  });
  let earned = 0;
  for (let i = 1; i <= jd; i++) {
    const t = local(start)
      .plus({ days: i - 1 })
      .toJSDate();
    const c = contracts.find((c) => c.at <= t && (!c.until || c.until > t));
    if (c)
      earned +=
        accrual(data(c).base, days, i) - accrual(data(c).base, days, i - 1);
  }
  const adjustments = await db.document.findMany({
    where: { kind: "attendance", owner, at: { gte: start, lte: when } },
  });
  earned = Math.max(
    0,
    earned + adjustments.reduce((s, x) => s + data(x).amount, 0),
  );
  const contract = contracts.find(
    (c) => c.at <= when && (!c.until || c.until > when),
  );
  const entries = await db.journalLine.findMany({
    where: {
      account: {
        in: [
          "pay:" + owner,
          "held:" + owner,
          "petty:" + owner,
          "reserve:" + owner,
        ],
      },
      entry: { at: { gte: start, lt: end } },
    },
    include: { entry: true },
    orderBy: { entry: { at: "desc" } },
  });
  const total = (action: string) =>
    entries
      .filter((l) => l.entry.action === action && l.account === "pay:" + owner)
      .reduce((s, l) => s - num(l.amount), 0);
  const held = -(await balance(db, "held:" + owner)),
    available = -(await balance(db, "pay:" + owner)),
    petty = await balance(db, "petty:" + owner);
  const sales = (
    await db.document.findMany({
      where: { kind: "sale", at: { gte: start, lt: end } },
    })
  )
    .map(data)
    .filter((x) => x.worker === owner)
    .reduce((s, x) => s + x.net - x.refunded, 0);
  const base = data(await get(db, "baseline:" + owner + ":" + key)).amount;
  const estimate = base ? commission(sales, base, cfg.brackets) : null;
  const lastCount = await db.document.findFirst({
    where: { kind: "pettyCount", owner },
    orderBy: { at: "desc" },
  });
  const side = await incentiveMetrics(db, owner, when);
  return {
    owner,
    key,
    side,
    adjustments,
    contract: data(contract).base,
    destination: data(contract).mask,
    days,
    jd,
    earned,
    sales,
    base,
    estimate,
    target: base
      ? Math.ceil(Math.max(0, base - sales) / (days - jd + 1))
      : null,
    posted: total("salary"),
    bonus: total("commission") + total("commissionCorrection"),
    reimburse: total("expense"),
    paid: -entries
      .filter((l) => l.entry.action === "payout")
      .reduce((s, l) => s - num(l.amount), 0),
    available,
    held,
    petty,
    reserved: await balance(db, "reserve:" + owner),
    lastCount,
    countDue: !lastCount || local(lastCount.at).plus({ days: 7 }) <= local(),
    low: petty < cfg.alert,
    entries,
    closed: !!(await get(db, "close:" + owner + ":" + key)),
  };
}
async function worker(db: DB, id: unknown) {
  const u = await db.user.findFirst({
    where: { id: str(id), role: "worker", active: true },
  });
  check(u, "کارمند یافت نشد");
  return u.id;
}
async function pendingFund(db: DB, owner: string) {
  const cfg = await policy(db),
    petty = await balance(db, "petty:" + owner),
    reserved = await balance(db, "reserve:" + owner);
  const old = await db.payRequest.findFirst({
    where: { owner, kind: "fund", state: { in: ["approved", "pending"] } },
  });
  if (old) return old;
  const amount = cfg.float - petty - reserved;
  check(amount > 0, "تنخواه کسری ندارد");
  return db.payRequest.create({
    data: { kind: "fund", amount, owner, details: "{}" },
  });
}
export async function payroll(db: DB, a: Actor, action: string, p: Input) {
  const cfg = await policy(db);
  if (action === "pettyCount") {
    role(a, "worker");
    const actual = num(p.actual, 0),
      expected = await balance(db, "petty:" + a.id);
    return add(db, "pettyCount", a.id, {
      actual,
      expected,
      difference: actual - expected,
      note: actual !== expected ? str(p.note) : "",
    });
  }
  if (action === "correctBonus") {
    role(a, "manager");
    const r = await db.payRequest.findUnique({ where: { id: str(p.id) } });
    check(
      r &&
        r.kind === "commission" &&
        r.state === "paid" &&
        a.id !== r.owner &&
        r.version === num(p.version),
      "پاداش تأییدشده با نسخه معتبر لازم است",
      409,
    );
    const details = JSON.parse(r.details),
      total = num(p.total, 0),
      delta = total - (details.corrected ?? num(r.amount)),
      reason = str(p.reason);
    check(delta !== 0, "مبلغ تغییر نکرده است");
    const entry = await db.journalEntry.findUniqueOrThrow({
      where: { source_action: { source: r.id, action: "commission" } },
    });
    await post(
      db,
      a.id,
      r.id + ":" + r.version,
      "commissionCorrection",
      reason,
      { "expense:commission": delta, ["pay:" + r.owner]: -delta },
      new Date(),
      entry.policy,
      entry.id,
    );
    await db.payRequest.update({
      where: { id: r.id, version: r.version },
      data: {
        version: { increment: 1 },
        details: json({ ...details, corrected: total }),
      },
    });
    await add(db, "decision", r.owner, {
      request: r.id,
      actor: a.id,
      state: "corrected",
      reason,
      delta,
      total,
    });
    await notify(
      db,
      "correction:" + r.id + ":" + r.version,
      r.owner,
      "تعدیل پاداش " + delta.toLocaleString("fa-IR") + " تومان",
    );
    return { total, delta };
  }
  if (
    ["contract", "baseline", "salary", "bonus", "adjust", "resolve"].includes(
      action,
    )
  ) {
    role(a, "manager");
    const owner = await worker(db, p.owner);
    check(owner !== a.id, "تأیید شخصی مجاز نیست", 403);
    if (action === "contract") {
      check(
        !(await db.document.count({
          where: { kind: "close", owner, at: { gte: day(p.start).toJSDate() } },
        })),
        "دوره بسته است",
      );
      const start = day(p.start),
        end = p.end ? day(p.end) : null;
      const card = digits(p.card).replace(/[ -]/g, "");
      check(
        /^([0-9]{16}|[0-9]{24})$/.test(card) &&
          p.verified === true &&
          (!end || end > start),
        "مقصد و دوره قرارداد را تأیید کنید",
      );
      return add(
        db,
        "contract",
        owner,
        {
          base: num(p.base, 1),
          mask: "•••• " + card.slice(-4),
          fingerprint: digest(card),
          verifiedBy: a.id,
        },
        undefined,
        start.toJSDate(),
        end?.toJSDate(),
      );
    }
    if (action === "resolve") {
      const row = await get(db, str(p.id));
      check(
        row?.kind === "case" && row.owner === owner && row.state === "active",
      );
      const amount = data(row).amount;
      const reason = str(p.reason);
      if (amount)
        await post(db, a.id, row.id, "return", str(p.reason), {
          ["reserve:" + owner]: -amount,
          ["petty:" + owner]: amount,
        });
      return revise(db, row, p.version, "closed", {
        ...data(row),
        resolution: reason,
        actor: a.id,
      });
    }
    if (action === "adjust") {
      const n = num(p.amount);
      return post(db, a.id, randomUUID(), "adjust", str(p.reason), {
        "expense:payroll": n,
        ["pay:" + owner]: -n,
      });
    }
    const when = p.date ? day(p.date).toJSDate() : new Date(),
      m = period(when),
      key = owner + ":" + m.key;
    if (action === "baseline") {
      check(m.start > new Date(), "مبنا باید پیش از دوره ثبت شود");
      return add(
        db,
        "baseline",
        owner,
        {
          amount: num(p.amount, 1),
          reason: str(p.reason),
          draft: await baselineDraft(db, owner, when),
          policy: cfg.id,
        },
        "baseline:" + key,
      );
    }
    check(when <= new Date(), "ثبت دوره آینده مجاز نیست");
    const w = await slip(db, owner, when);
    if (action === "salary") {
      check(
        !(await db.journalLine.count({
          where: {
            account: "pay:" + owner,
            entry: { action: "salary", at: { gt: when, lt: m.end } },
          },
        })),
        "تاریخ پس از آخرین ثبت لازم است",
      );
      check(!w.closed && w.earned > 0, "دوره بسته یا قرارداد ناموجود است", 409);
      const delta = w.earned - w.posted;
      if (delta)
        await post(
          db,
          a.id,
          key + ":" + m.jd,
          "salary",
          "حقوق " + m.key,
          { "expense:payroll": delta, ["pay:" + owner]: -delta },
          when,
          cfg.id,
        );
      if (m.jd === m.days && m.end <= new Date())
        await add(
          db,
          "close",
          owner,
          { amount: w.earned },
          "close:" + key,
          when,
        );
      return { delta };
    }
    check(w.estimate && m.end <= new Date(), "مبنا یا پایان دوره لازم است");
    const side = num(p.side || w.side.amount, 0, cfg.sideCap);
    return db.payRequest.create({
      data: {
        id: "bonus:" + key,
        owner,
        kind: "commission",
        amount: num(w.estimate.amount + side, 1),
        details: json({
          side,
          calculation: w.side,
          reason: str(p.reason),
          period: m.key,
          base: w.base,
          sales: w.sales,
          parts: w.estimate.parts,
          policy: cfg.id,
        }),
      },
    });
  }
  if (
    ["expense", "withdraw", "fund", "advance", "permission"].includes(action)
  ) {
    role(a, "worker");
    const owner = a.id;
    if (action === "fund") return pendingFund(db, owner);
    const amount = num(p.amount, 1),
      id = randomUUID(),
      details: Input = {
        note: String(p.note ?? "").slice(0, 300),
        policy: cfg.id,
      };
    let petty = 0,
      destination: string | undefined;
    if (action === "permission") {
      check(
        [
          "utility",
          "repairs",
          "marketing",
          "internet",
          "asset",
          "inventory",
          "other",
          "game",
          "rent",
        ].includes(str(p.category)),
        "دسته نامعتبر",
      );
      details.category = p.category;
      details.note = str(p.note);
    } else if (action === "expense") {
      petty = num(p.petty ?? 0, 0, amount);
      if (p.source)
        check(
          (p.source === "petty" && petty === amount) ||
            (p.source === "personal" && !petty) ||
            (p.source === "mixed" && petty > 0 && petty < amount),
          "جمع سهم تنخواه و شخصی درست نیست",
        );
      check(
        [
          "utility",
          "repairs",
          "marketing",
          "internet",
          "asset",
          "inventory",
          "other",
          "game",
          "rent",
        ].includes(str(p.category)),
        "دسته نامعتبر",
      );
      details.category = p.category;
      if (p.image) details.image = await evidence(db, owner, p.image);
      if (p.permission) {
        const permit = await db.payRequest.findFirst({
          where: {
            id: str(p.permission),
            owner,
            kind: "permission",
            state: "approved",
            amount: { gte: amount },
          },
        });
        if (permit && JSON.parse(permit.details).category === p.category) {
          await db.payRequest.update({
            where: { id: permit.id, version: permit.version },
            data: { state: "used", version: { increment: 1 } },
          });
          details.permission = permit.id;
        } else details.mismatch = true;
      }
      details.exception =
        !p.image ||
        !!details.mismatch ||
        (amount > cfg.threshold && !details.permission);
      if (petty) {
        const covered = Math.min(
          petty,
          Math.max(0, await balance(db, "petty:" + owner)),
        );
        if (covered < petty) {
          details.gap = petty - covered;
          details.exception = true;
        }
        if (covered)
          await post(db, owner, id, "reserve", "رزرو تنخواه", {
            ["petty:" + owner]: -covered,
            ["reserve:" + owner]: covered,
          });
      }
    } else {
      const w = await slip(db, owner);
      destination = w.destination;
      check(destination, "مقصد تأیید نشده است");
      if (action === "withdraw") {
        check(amount <= w.available, "موجودی قابل برداشت کافی نیست", 409);
        await post(db, owner, id, "hold", "درخواست برداشت", {
          ["pay:" + owner]: amount,
          ["held:" + owner]: -amount,
        });
      } else details.recovery = str(p.recovery);
    }
    return db.payRequest.create({
      data: {
        id,
        owner,
        kind: action,
        amount,
        petty,
        destination,
        details: json(details),
      },
    });
  }
  const r = await db.payRequest.findUnique({ where: { id: str(p.id) } });
  check(r, "درخواست یافت نشد", 404);
  const { id, owner, kind } = r,
    n = num(r.amount),
    petty = num(r.petty),
    details = JSON.parse(r.details);
  const reason = String(p.reason || "").trim();
  if (action === "resubmit") {
    role(a, "worker");
    check(
      a.id === owner &&
        kind === "expense" &&
        r.state === "returned" &&
        num(p.version) === r.version,
      "درخواست قابل اصلاح نیست",
      409,
    );
    await add(db, "revision", owner, {
      request: id,
      version: r.version,
      details,
    });
    if (p.image) details.image = await evidence(db, owner, p.image);
    details.note = str(p.note);
    details.exception =
      !!details.gap ||
      !details.image ||
      !!details.mismatch ||
      (n > cfg.threshold && !details.permission);
    await db.payRequest.update({
      where: { id, version: r.version },
      data: {
        details: json(details),
        state: "pending",
        version: { increment: 1 },
      },
    });
    return add(db, "decision", owner, {
      actor: a.id,
      request: id,
      state: "pending",
      reason: "اصلاح مستندات",
    });
  }
  if (action === "cancel" && r.state === "pending" && owner === a.id)
    role(a, "worker");
  else {
    role(a, "manager");
    check(a.id !== owner, "تأیید شخصی مجاز نیست", 403);
  }
  check(
    r.version === num(p.version) && ["pending", "approved"].includes(r.state),
    "نسخه درخواست تغییر کرده",
    409,
  );
  let state = "",
    proof: string | undefined;
  if (action === "proof") {
    check(
      r.state === "approved" &&
        ["withdraw", "fund", "advance"].includes(kind) &&
        num(p.amount, 1) === n &&
        p.success === true,
      "تأیید و مبلغ کامل لازم است",
    );
    proof = digits(str(p.reference)).replace(/\s/g, "");
    check(proof.length >= 4, "شماره پیگیری کوتاه است");
    const timestamp = digits(str(p.at));
    const match = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}) (\d{1,2}):(\d{2})$/.exec(
      timestamp,
    );
    const paidAt = match
      ? day(match[1]).set({
          hour: num(match[2], 0, 23),
          minute: num(match[3], 0, 59),
        })
      : local(new Date(timestamp));
    check(
      paidAt.isValid && paidAt <= local() && paidAt.toMillis() >= +r.at - 60000,
      "زمان پرداخت نامعتبر",
    );
    if (kind === "fund")
      check(
        n +
          (await balance(db, "petty:" + owner)) +
          (await balance(db, "reserve:" + owner)) <=
          cfg.float,
        "کسری تنخواه تغییر کرده است، درخواست را بازبینی کنید",
        409,
      );
    details.proof = await evidence(db, owner, p.image);
    details.bank = str(p.bank);
    details.paidAt = paidAt.toISO();
    const account =
      kind === "fund" ? "petty:" : kind === "advance" ? "advance:" : "held:";
    await post(
      db,
      a.id,
      id,
      kind === "withdraw" ? "payout" : "fund",
      "پرداخت دستی " + proof,
      { bank: -n, [account + owner]: n },
      paidAt.toJSDate(),
    );
    if (kind === "advance")
      await add(
        db,
        "recovery",
        owner,
        { amount: n, terms: details.recovery },
        "recovery:" + id,
      );
    state = "paid";
  } else if (["cancel", "reject", "return"].includes(action)) {
    check(
      r.state === "pending" || (action === "cancel" && a.role === "manager"),
      "لغو فقط با مدیر",
      409,
    );
    if (a.id !== owner) str(reason);
    if (kind === "withdraw")
      await post(db, a.id, id, "release", reason || "لغو کارمند", {
        ["pay:" + owner]: -n,
        ["held:" + owner]: n,
      });
    if (action === "return")
      check(kind === "expense", "فقط مستندات خرید را می‌توان برگشت داد");
    if (petty && action !== "return")
      await add(db, "case", owner, {
        amount: petty - (details.gap || 0),
        gap: details.gap || 0,
        request: id,
        reason,
      });
    state =
      action === "cancel"
        ? "canceled"
        : action === "return"
          ? "returned"
          : "rejected";
  } else {
    check(
      action === "approve" && r.state === "pending",
      "تکرار تأیید ممکن نیست",
      409,
    );
    state = "approved";
    if (kind === "expense") {
      if (details.exception) str(reason);
      if (details.gap) {
        check(
          (await balance(db, "petty:" + owner)) >= details.gap,
          "ابتدا شارژ مستند تنخواه یا اصلاح خرید لازم است",
          409,
        );
        await post(db, a.id, id, "cover", reason, {
          ["petty:" + owner]: -details.gap,
          ["reserve:" + owner]: details.gap,
        });
        details.covered = details.gap;
        delete details.gap;
      }
      if (details.category === "asset") {
        const record = await register(db, id, p, r.at, n);
        details.asset = record.id;
      }
      const category = ["inventory", "asset"].includes(details.category)
        ? details.category
        : "expense:" + details.category;
      await post(db, a.id, id, "expense", reason || "تأیید خرید", {
        [category]: n,
        ["reserve:" + owner]: -petty,
        ["pay:" + owner]: petty - n,
      });
      state = "paid";
      if (petty && (await balance(db, "petty:" + owner)) < cfg.alert)
        await pendingFund(db, owner);
    }
    if (kind === "commission") {
      await post(db, a.id, id, "commission", reason || "پاداش تأیید شده", {
        "expense:commission": n,
        ["pay:" + owner]: -n,
      });
      state = "paid";
    }
    if (kind === "permission" || kind === "advance")
      details.approval = str(reason);
  }
  const changed = await db.payRequest.updateMany({
    where: { id, version: r.version, state: r.state },
    data: { state, version: { increment: 1 }, details: json(details), proof },
  });
  check(changed.count, "درخواست تغییر کرده", 409);
  await add(db, "decision", owner, { actor: a.id, request: id, state, reason });
  await notify(
    db,
    "decision:" + id + ":" + r.version,
    owner,
    "وضعیت درخواست شما تغییر کرد",
  );
  return { id, state, available: -(await balance(db, "pay:" + owner)) };
}
export async function workplace(db: DB, a: Actor, p: Input) {
  const manager = a.role === "manager";
  if (!manager && a.role !== "worker") return {};
  const workers = manager
    ? await db.user.findMany({
        where: { active: true, role: "worker" },
        select: { id: true, fullName: true },
      })
    : [];
  const owner = manager
    ? p.owner
      ? await worker(db, p.owner)
      : workers[0]?.id
    : a.id;
  if (!manager && p.owner) check(p.owner === owner, "دسترسی ندارید", 403);
  const where = manager ? {} : { owner };
  const requests = await db.payRequest.findMany({
    where,
    orderBy: { at: "desc" },
  });
  const decisions = await db.document.findMany({
    where: {
      ...where,
      kind: { in: ["decision", "case", "recovery", "pettyCount"] },
    },
    orderBy: { at: "desc" },
  });
  const reservations = await db.reservation.findMany({
    where: {
      scheduledFor: { gte: local().startOf("day").toJSDate() },
      status: { in: ["confirmed", "pending", "started"] },
    },
    select: {
      device: { select: { label: true } },
      scheduledFor: true,
      durationMinutes: true,
      numberOfPlayers: true,
      code: true,
    },
    orderBy: { scheduledFor: "asc" },
    take: 60,
  });
  const liabilities = manager
    ? await Promise.all(
        workers.map(async (u) => ({
          owner: u.id,
          amount:
            -(await balance(db, "pay:" + u.id)) -
            (await balance(db, "held:" + u.id)),
        })),
      )
    : [];
  return {
    workers,
    liabilities,
    requests,
    decisions,
    reservations,
    slip: owner
      ? await slip(db, owner, p.date ? day(p.date).toJSDate() : undefined)
      : null,
  };
}
