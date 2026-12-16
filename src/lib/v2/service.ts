import { maintain, evaluateCampaign } from "./jobs";
import { offers } from "./offers";
import { employment } from "./incentives";
import { growth, growthView } from "./growth";
import { importer } from "./import";
import { finance, report } from "./finance";
import { workplace, payroll } from "./pay";
import {
  DB,
  Actor,
  Input,
  add,
  check,
  config,
  data,
  day,
  digest,
  get,
  json,
  policy,
  revise,
  role,
  str,
  num,
} from "./core";
import { summary, budget, settle, refund, customer, quote } from "./club";
import { orderDecision, rule, templates } from "./missions";
export async function execute(db: DB, a: Actor, action: string, p: Input) {
  if (
    [
      "pass",
      "buy",
      "offer",
      "student",
      "league",
      "fixture",
      "result",
      "goal",
    ].includes(action)
  )
    return offers(db, a, action, p);
  if (
    [
      "campaign",
      "waitlist",
      "shift",
      "stock",
      "outage",
      "holiday",
      "drain",
      "ask",
    ].includes(action)
  )
    return growth(db, a, action, p);
  if (action === "order") return orderDecision(db, a, p);
  if (a.role === "customer") return customer(db, a, action, p);
  role(a, "worker", "manager", "operator");
  if (action === "finish") {
    const d = await get(db, str(p.id));
    check(d?.kind === "service");
    return revise(db, d, p.version, "fulfilled");
  }
  if (action === "quote") return quote(db, p);
  if (action === "settle") return settle(db, a, p);
  if (
    [
      "permission",
      "resubmit",
      "contract",
      "baseline",
      "salary",
      "bonus",
      "expense",
      "withdraw",
      "fund",
      "advance",
      "approve",
      "proof",
      "reject",
      "return",
      "cancel",
      "adjust",
      "resolve",
    ].includes(action)
  )
    return payroll(db, a, action, p);
  role(a, "manager");
  if (action === "referralReview") {
    const ref = await get(db, str(p.id));
    check(
      ref?.kind === "referral" && ref.state === "flagged",
      "نیاز به بررسی ندارد",
    );
    await add(db, "referralDecision", ref.owner, {
      actor: a.id,
      reason: str(p.reason),
      accepted: p.accept === true,
    });
    return revise(db, ref, p.version, p.accept === true ? "active" : "blocked");
  }
  if (action === "maintenance") return maintain(db, a.id);
  if (action === "evaluate") return evaluateCampaign(db, str(p.id));
  if (
    ["book", "depreciate", "valuation", "repair", "dispose", "vendor"].includes(
      action,
    )
  )
    return finance(db, a, action, p);
  if (["preview", "commit", "undo"].includes(action))
    return importer(db, a, action, p);
  if (
    [
      "attendance",
      "rota",
      "draft",
      "attributeSubscription",
      "eventProfit",
      "winback",
      "recover",
    ].includes(action)
  )
    return employment(db, a, action, p);
  if (action === "refund") return refund(db, a, p);
  if (action === "pause") {
    const d = await get(db, str(p.id));
    check(d && ["rule", "shop", "campaign", "pass", "offer"].includes(d.kind));
    return revise(db, d, p.version, d.state === "active" ? "paused" : "active");
  }
  if (action === "shop")
    return add(db, "shop", a.id, {
      title: str(p.title),
      type: str(p.type),
      price: num(p.price, 1),
      stock: num(p.stock, 1),
    });
  if (action === "policy" || action === "rule") {
    const value = action === "policy" ? config(p) : rule(p);
    const hash = digest(json([value, p.start]));
    const at = day(p.start).toJSDate();
    if (!p.hash)
      return {
        value,
        hash,
        budget: await budget(db),
        warning:
          "rates" in value && Math.max(...value.rates) > value.budget
            ? "نرخ سطح از سقف بودجه بیشتر است"
            : "",
      };
    check(hash === p.hash, "دوباره پیش‌نمایش بگیرید", 409);
    return add(
      db,
      action,
      a.id,
      value,
      undefined,
      at,
      "end" in value ? value.end : undefined,
    );
  }
  check(false, "عملیات نامعتبر");
}
export async function view(db: DB, a: Actor, p: Input) {
  const id = a.id;
  const devices = await db.device.findMany({
    where: { active: true },
    select: { id: true, label: true, status: true },
    orderBy: { sortOrder: "asc" },
  });
  if (a.role === "customer") {
    const member = await get(db, "member:" + id);
    const docs = await db.document.findMany({
      where: {
        OR: [
          {
            owner: id,
            kind: {
              in: [
                "order",
                "xp",
                "badge",
                "minutes",
                "consent",
                "service",
                "waitlist",
                "ticket",
                "coins",
              ],
            },
          },
          {
            kind: {
              in: ["rule", "shop", "fixture", "offer", "pass", "league"],
            },
            state: { in: ["active", "finished"] },
          },
        ],
      },
      orderBy: { at: "desc" },
    });
    const teams = (
      await db.document.findMany({ where: { kind: "team" } })
    ).filter((t) => data(t).members.includes(id));
    const teamStatus = [];
    for (const team of teams) {
      const members = data(team).members;
      const visits = await db.saleShare.findMany({
        where: {
          member: { in: members },
          net: { gt: 0 },
          at: { gte: team.at },
        },
        select: { invoice: true },
      });
      teamStatus.push({
        id: team.id,
        visits: new Set(visits.map((v) => v.invoice)).size,
        captain: team.owner === id,
      });
    }
    const leaderboard = [];
    for (const m of await db.document.findMany({ where: { kind: "member" } }))
      if (data(m).public)
        leaderboard.push({
          alias: data(m).alias,
          xp: (await summary(db, m.owner)).xp,
        });
    return {
      id,
      member,
      devices,
      teams,
      teamStatus,
      leaderboard: leaderboard.sort((x, y) => y.xp - x.xp).slice(0, 20),
      docs: docs.map((d) => {
        const value = data(d);
        if (d.kind === "rule") {
          delete value.budget;
          delete value.audience;
        }
        return { ...d, data: json(value), owner: undefined };
      }),
      ...(await summary(db, id)),
      history: await db.saleShare.findMany({
        where: { member: id },
        orderBy: { at: "desc" },
      }),
      messages: await db.job.findMany({
        where: { owner: id, state: { in: ["inbox", "sent"] } },
        select: { body: true, due: true },
        orderBy: { due: "desc" },
      }),
    };
  }
  role(a, "manager", "worker", "operator");
  const orders = await db.document.findMany({
    where: { kind: { in: ["order", "service"] }, state: "active" },
  });
  if (p.section === "checkout") return { available: true };
  const staff = {
    orders,
    devices,
    ...(await workplace(db, a, p)),
    policy: a.role === "manager" ? await policy(db) : undefined,
  };
  if (p.section === "pay") return staff;
  if (a.role !== "manager") return staff;
  if (p.section === "growth") return { devices, ...(await growthView(db, p)) };
  if (p.section === "finance")
    return {
      ...(await report(db, p)),
      batches: await db.document.findMany({
        where: { kind: "import" },
        select: { id: true, at: true, state: true, version: true },
      }),
    };
  return {
    ...staff,
    templates,
    budget: await budget(db),
    policy: await policy(db),
    docs: await db.document.findMany({
      where: {
        kind: {
          in: [
            "sale",
            "referral",
            "rule",
            "shop",
            "unfunded",
            "shortfall",
            "feedback",
            "policy",
            "fixture",
            "team",
            "pass",
            "offer",
            "league",
          ],
        },
      },
      orderBy: { at: "desc" },
      take: 300,
    }),
  };
}
