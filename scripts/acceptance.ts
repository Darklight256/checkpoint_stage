import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import Excel from "exceljs";
import { prisma as db } from "../src/lib/prisma";
import {
  Actor,
  Input,
  post,
  add,
  day,
  local,
  command,
  balance,
  data,
  get,
  revise,
  period,
  num,
  allocate,
  digest,
  wallet,
} from "../src/lib/v2/core";
import { execute, view } from "../src/lib/v2/service";
import { cancelCombo } from "../src/lib/v2/hall";
import { summary, budget } from "../src/lib/v2/club";
import { commission, accrual, slip } from "../src/lib/v2/pay";
import { capacity, drain } from "../src/lib/v2/growth";
import {
  investment,
  depreciation,
  depreciate,
  report,
} from "../src/lib/v2/finance";
import {
  applySessionStart,
  applySessionEnd,
  recordMobilePayment,
} from "../src/lib/mobile-sync";
import {
  createMobileToken,
  revokeMobileToken,
  resolveMobileUser,
} from "../src/lib/mobile-auth";
const manager = { role: "manager", id: "boss" },
  worker = { role: "worker", id: "worker" },
  other = { role: "worker", id: "other" };
const run = async (
  a: Actor,
  action: string,
  p: Input = {},
  key: string = randomUUID(),
) =>
  (await command(a, key, action, p, (tx) => execute(tx, a, action, p))).value;
const check = (id: string) => console.log("PASS", id);
const receipt = async (r: number) =>
  "data:image/png;base64," +
  (
    await sharp({
      create: {
        width: 10,
        height: 10,
        channels: 3,
        background: { r, g: 1, b: 20 },
      },
    })
      .png()
      .toBuffer()
  ).toString("base64");
async function main() {
  assert.match(
    process.env.DATABASE_URL || "",
    /^file:.*\/checkpoint-[\w-]+\/qa.db$/,
  );
  assert.equal(await balance(db, "paid:legacy"), -57000);
  assert.equal(
    await db.setting.count({ where: { key: "kavenegarApiKey" } }),
    0,
  );
  assert.equal(
    await db.journalEntry.count({ where: { action: "opening" } }),
    1,
  );
  await assert.rejects(db.journalLine.deleteMany());
  assert.deepEqual(allocate(101, [1, 1, 1]), [34, 33, 34]);
  assert.equal(num("۱۲٣"), 123);
  for (const a of [manager, worker, other])
    await db.user.create({
      data: {
        ...a,
        username: a.id,
        fullName: "آزمایشی " + a.id,
        passwordHash: digest(randomUUID()),
      },
    });
  await db.tariff.create({
    data: { id: "t", name: "آزمایش", hourlyRate: 100000, isDefault: true },
  });
  for (let i = 0; i < 5; i++)
    await db.device.create({
      data: { id: "d" + i, label: "دستگاه " + i, name: "آزمایشی" },
    });
  const h = 3600000,
    one = capacity([[0, 12 * h]], [], [], 0);
  assert.equal(one.available * 5 * 30, 1800);
  assert.equal(capacity([[0, 60 * h]], [], [], 6000000).perHour, 100000);
  assert.equal(
    capacity(
      [[0, 12 * h]],
      [
        [0, h],
        [0, 2 * h],
      ],
      [
        {
          interval: [0, 12 * h],
          pauses: [
            [3 * h, 5 * h],
            [4 * h, 6 * h],
          ],
        },
      ],
      0,
    ).used,
    7,
  );
  check("T01");
  const actors = Array.from({ length: 4 }, (_, i) => ({
    id: "m" + i,
    role: "customer",
  }));
  const parts = [];
  for (const m of actors) {
    await db.customer.create({
      data: { id: m.id, fullName: "عضو", lastLoginAt: new Date() },
    });
    await run(m, "join", { alias: "عضو", marketing: true });
    await db.saleShare.create({
      data: {
        member: m.id,
        invoice: "history",
        net: 2500000,
        original: 2500000,
        rate: 0,
        reward: 0,
        policy: "old",
      },
    });
    parts.push(await run(m, "qr", { promo: 0, paid: 0 }));
  }
  const inv = async (id: string, n: number) =>
    db.invoice.create({
      data: {
        id,
        code: id,
        totalAmount: n,
        itemsJson: "[]",
        session: {
          create: {
            deviceId: "d0",
            tariffId: "t",
            createdById: worker.id,
            status: "ended",
            numberOfPlayers: 4,
            endedAt: new Date(),
            finalAmount: n,
          },
        },
      },
    });
  await inv("bill", 600000);
  const p = { invoiceId: "bill", token: parts[0].token, parts, cash: 600000 };
  const q = await run(worker, "quote", p),
    cmd = { ...p, hash: q.hash };
  await assert.rejects(run(worker, "settle", { ...cmd, price: 1 }));
  await run(worker, "settle", cmd, "settle-001");
  await run(worker, "settle", cmd, "settle-001");
  await assert.rejects(
    run(worker, "settle", { ...cmd, cash: 1 }, "settle-001"),
  );
  for (const m of actors) {
    const w = await summary(db, m.id);
    assert.equal(w.xp, 265);
    assert.equal(w.promo, 4500);
  }
  check("T02");
  const back = {
    invoiceId: "bill",
    version: 1,
    amount: 600000,
    reason: "بازگشت آزمایشی",
  };
  await run(manager, "refund", back, "refund-01");
  await run(manager, "refund", back, "refund-01");
  for (const m of actors) {
    const w = await summary(db, m.id);
    assert.equal(w.xp, 250);
    assert.equal(w.promo, 0);
  }
  check("T04");
  const member = actors[0];
  for (const [id, n, days] of [
    ["first", 75000, 2],
    ["later", 75000, 3],
    ["expired", 25000, -2],
  ] as const)
    await db.promoLot.create({
      data: {
        id,
        owner: member.id,
        face: n,
        balance: n,
        expires: local().plus({ days }).toJSDate(),
      },
    });
  await inv("promo", 500000);
  const t = await run(member, "qr", { promo: 150000, paid: 0 }),
    input = { token: t.token, invoiceId: "promo" };
  const limit = await run(worker, "quote", input);
  assert.equal(limit.limit, 100000);
  await run(worker, "settle", {
    ...input,
    promo: 100000,
    cash: 400000,
    hash: limit.hash,
  });
  assert.equal((await summary(db, member.id)).promo, 62000);
  assert.equal(
    (await db.promoLot.findUniqueOrThrow({ where: { id: "first" } })).balance,
    0n,
  );
  check("T03");
  await run(manager, "refund", { ...back, invoiceId: "promo", amount: 200000 });
  assert.equal((await summary(db, member.id)).promo, 56000);
  assert.equal((await summary(db, member.id)).xp, 270);
  const M = 1000000;
  assert.deepEqual(
    [150, 165, 180, 195, 225, 250, 300].map(
      (n) => commission(n * M, 150 * M).amount,
    ),
    [0, 750000, 1950000, 3450000, 7050000, 10800000, 18300000],
  );
  const owner = worker.id;
  await run(manager, "contract", {
    owner,
    start: "۱۴۰۲/۱/۱",
    base: 30 * M,
    card: "0000000000000000",
    verified: true,
  });
  await post(db, manager.id, "salary", "salary", "حقوق", {
    "expense:payroll": 18 * M,
    "pay:worker": -18 * M,
  });
  const bonus = await db.payRequest.create({
    data: { kind: "commission", amount: 1500000, owner, details: "{}" },
  });
  await run(manager, "approve", { id: bonus.id, version: 1 });
  await assert.rejects(run(manager, "approve", { id: bonus.id, version: 1 }));
  check("T05");
  const exp = await run(worker, "expense", {
    amount: 850000,
    category: "other",
    petty: 0,
  });
  await run(manager, "approve", {
    id: exp.id,
    version: 1,
    reason: "تأیید استثنا",
  });
  const withdraw = async (amount: number) =>
    run(worker, "withdraw", { amount });
  const payout = await withdraw(10 * M);
  await run(manager, "approve", { id: payout.id, version: 1 });
  const proof = {
    id: payout.id,
    amount: 10 * M,
    version: 2,
    success: true,
    reference: "test-001",
    at: new Date().toISOString(),
    bank: "آزمون",
  };
  await assert.rejects(run(manager, "proof", proof));
  assert.equal(
    (await db.payRequest.findUniqueOrThrow({ where: { id: payout.id } })).state,
    "approved",
  );
  await run(manager, "proof", { ...proof, image: await receipt(10) });
  const available = async () => (await slip(db, owner)).available;
  assert.equal(await available(), 10350000);
  const request = await withdraw(5 * M);
  assert.equal(await available(), 5350000);
  await run(manager, "approve", { id: request.id, version: 1 });
  assert.equal(await available(), 5350000);
  await assert.rejects(
    run(manager, "proof", {
      ...proof,
      id: request.id,
      amount: 5 * M,
      image: await receipt(90),
    }),
  );
  await run(manager, "cancel", { id: request.id, version: 2, reason: "لغو" });
  check("T06");
  const outcomes = await Promise.allSettled([withdraw(8 * M), withdraw(8 * M)]);
  const wins = outcomes.filter((x) => x.status === "fulfilled");
  assert.equal(wins.length, 1);
  await run(manager, "reject", {
    id: wins[0].value.id,
    version: 1,
    reason: "رد",
  });
  assert.equal(await available(), 10350000);
  check("T07");
  const fund = await run(worker, "fund");
  await run(manager, "approve", { id: fund.id, version: 1 });
  await run(manager, "proof", {
    ...proof,
    id: fund.id,
    at: new Date().toISOString(),
    amount: 3 * M,
    reference: "test-002",
    image: await receipt(33),
  });
  const purchase = {
    amount: 800000,
    category: "repairs",
    petty: 500000,
    image: await receipt(120),
  };
  const mixed = await run(worker, "expense", purchase, "expense-123");
  assert.equal(
    (await run(worker, "expense", purchase, "expense-123")).id,
    mixed.id,
  );
  const old = await available();
  await run(manager, "approve", {
    id: mixed.id,
    version: 1,
    reason: "استثنای مجاز",
  });
  assert.equal(await balance(db, "expense:repairs"), 800000);
  assert.equal(await available(), old + 300000);
  assert.equal((await slip(db, owner)).petty, 2500000);
  check("T08");
  const file = (ext: string) =>
    "data:application/octet-stream;base64," +
    readFileSync("docs/checkpoint-v2/sample." + ext).toString("base64");
  const csv = { unit: "تومان", file: file("csv") };
  const x = await run(manager, "preview", { ...csv, file: file("xlsx") });
  assert.equal(x.rows.length, 2);
  assert(
    x.rows.every((r: any) => !r.error),
    JSON.stringify(x),
  );
  const preview = await run(manager, "preview", csv);
  const first = await report(db, { period: "year", from: "1403-01-01" });
  const commit = {
    ...csv,
    id: preview.id,
    hash: preview.hash,
    confirm: true,
    reason: "تطبیق",
  };
  await assert.rejects(run(manager, "commit", { ...commit, unit: "ریال" }));
  await run(manager, "commit", commit);
  assert((await run(manager, "commit", commit)).replay);
  const second = await report(db, { period: "year", from: "1403-01-01" });
  assert.equal(second.net, first.net);
  assert.equal(second.accounts.bank.movement, 40 * M);
  assert.equal(second.accounts.asset.movement, 60 * M);
  check("T11");
  let book = 60 * M;
  for (let i = 0; i <= 48; i++) book -= depreciation(60 * M, 12 * M, 48, i);
  assert.equal(book, 12 * M);
  const asset = second.assets[0];
  assert.equal(await depreciate(db, manager.id, asset, asset.start, 1), M);
  assert.equal(await depreciate(db, manager.id, asset, asset.start, 1), 0);
  check("T09");
  const stats = investment(
    [
      { date: new Date("2024-06-01"), value: -100 * M },
      { date: new Date("2025-06-01"), value: 140 * M },
    ],
    0.4,
  );
  assert(Math.abs(stats.npv!) < 0.01 && Math.abs(stats.irr! - 0.4) < 1e-8);
  check("T10");
  const start = {
    clientRef: "legacy-start",
    deviceId: "d1",
    tariffId: "t",
    startedAt: new Date(Date.now() - h).toISOString(),
  };
  await applySessionStart(owner, start);
  const end = {
    sessionClientRef: start.clientRef,
    clientRef: "legacy-end",
    payment: { clientRef: "legacy-pay", method: "cash", fullPayment: true },
  };
  await applySessionEnd(owner, end);
  await applySessionEnd(owner, end);
  assert.equal(
    await db.payment.count({ where: { clientRef: "legacy-pay" } }),
    1,
  );
  assert.equal(await db.evidence.count(), 3);
  check("T12 server replay");
  await assert.rejects(view(db, other, { owner }));
  await assert.rejects(run(worker, "approve", { id: mixed.id, version: 1 }));
  await assert.rejects(
    run({ ...manager, id: owner }, "approve", { id: mixed.id, version: 1 }),
  );
  const token = await createMobileToken(owner);
  await revokeMobileToken(token);
  assert.equal(
    await resolveMobileUser(
      new Request("http://localhost", {
        headers: { Authorization: "Bearer " + token },
      }),
    ),
    null,
  );
  assert(await db.activityLog.count({ where: { action: "v2.denied" } }));
  check("T13");
  const message = {
    title: "خوشامد",
    trigger: "همه",
    limit: 4,
    delay: 0,
    cost: 10,
  };
  const test = await run(manager, "campaign", message);
  const id = await run(manager, "campaign", { ...message, hash: test.hash });
  await run(member, "join", { alias: "عضو", marketing: false, version: 1 });
  const now = local().plus({ days: 1 }).set({ hour: 12 }).toJSDate();
  await db.saleShare.create({
    data: {
      member: "m1",
      invoice: "returned",
      net: 10,
      original: 10,
      rate: 0,
      reward: 0,
      policy: "old",
      at: new Date(Date.now() + 1),
    },
  });
  await drain(db, now);
  assert.equal(
    await db.job.count({ where: { kind: "marketing", state: "sent" } }),
    2,
  );
  const next = await run(manager, "campaign", message);
  const paused = await run(manager, "campaign", {
    ...message,
    hash: next.hash,
  });
  await run(manager, "pause", { id: paused, version: 1 });
  assert.equal((await drain(db, now)).sent, 0);
  const reserve = () =>
    db.reservation.create({
      data: {
        deviceId: "d2",
        scheduledFor: now,
        slots: { create: { deviceId: "d2", startsAt: now } },
      },
    });
  assert.equal(
    (await Promise.allSettled([reserve(), reserve()])).filter(
      (r) => r.status === "fulfilled",
    ).length,
    1,
  );
  check("T14");
  for (const days of [29, 30, 31])
    assert.equal(accrual(30 * M, days, days), 30 * M);
  assert.equal(accrual(30 * M, 30, 15), 15 * M);
  const close = { owner, date: "1403-01-31" };
  await run(manager, "salary", close);
  await assert.rejects(run(manager, "salary", close));
  check("T15");
  assert.equal(period(new Date("2025-03-20T20:30:00Z")).jd, 1);
  assert.equal(period(new Date("2025-03-20T20:29:59Z")).jd, 30);
  check("T16");
  const plan = await run(manager, "pass", {
    title: "ماهانه",
    type: "ماهانه",
    stock: 1,
    price: 100000,
    minutes: 120,
    days: 30,
    start: "1402/01/01",
    end: "1410/01/01",
  });
  await wallet(db, manager.id, member.id, 300000, "credit", "آزمایشی");
  const purchasePass = {
    id: plan.id,
    price: 100000,
    version: 1,
    confirm: true,
  };
  const ticket = await run(member, "buy", purchasePass);
  await assert.rejects(run(member, "buy", purchasePass));
  assert.equal(await balance(db, "deferred:" + ticket.id), -100000);
  const attribution = { owner, member: member.id, reason: "فروش ثبت شده" };
  await run(manager, "attributeSubscription", attribution);
  await assert.rejects(
    run(manager, "attributeSubscription", { ...attribution, owner: "other" }),
  );
  assert.equal((await slip(db, owner)).side.rows[2], 2000);
  const used = await inv("ticket", 90000);
  await db.session.update({
    where: { id: used.sessionId },
    data: { billedMinutes: 60, startedAt: new Date(), endedAt: new Date() },
  });
  const benefit = {
    invoiceId: "ticket",
    token: (await run(member, "qr", { paid: 0, promo: 0 })).token,
    benefit: ticket.id,
  };
  const bq = await run(worker, "quote", benefit);
  assert.equal(bq.due, 0);
  await run(worker, "settle", { ...benefit, hash: bq.hash, cash: 0 });
  assert.equal(await balance(db, "deferred:" + ticket.id), -50000);
  assert.equal((await summary(db, member.id)).paid, 200000);
  await inv("principal", 120000);
  const pay = {
    invoiceId: "principal",
    token: (await run(member, "qr", { paid: 110000, promo: 0 })).token,
  };
  const pq = await run(worker, "quote", pay);
  await assert.rejects(
    run(worker, "settle", { ...pay, hash: pq.hash, cash: 0, paid: 120000 }),
  );
  await run(worker, "settle", {
    ...pay,
    hash: pq.hash,
    cash: 10000,
    paid: 110000,
  });
  assert.equal((await summary(db, member.id)).paid, 90000);
  assert.equal(await balance(db, "paid:" + member.id), -90000);
  const shop = await run(manager, "shop", {
    title: "خوراکی",
    type: "خوراکی",
    price: 1000,
    stock: 1,
  });
  const beforeShop = (await summary(db, member.id)).promo;
  const order = await run(member, "redeem", { id: shop.id, version: 1 });
  await assert.rejects(
    run(actors[1], "order", { id: order.id, version: 1, cancel: true }),
  );
  await run(member, "order", { id: order.id, version: 1, cancel: true });
  assert.equal((await summary(db, member.id)).promo, beforeShop);
  const team = await run(member, "team", { title: "گروه یک" }),
    opponent = await run(actors[2], "team", { title: "گروه دو" });
  const league = await run(manager, "league", { title: "لیگ" });
  const fixture = await run(manager, "fixture", {
    league: league.id,
    home: team.id,
    away: opponent.id,
    date: "1403/01/01",
  });
  await run(manager, "result", {
    id: fixture.id,
    version: 1,
    home: 3,
    away: 2,
  });
  assert.equal(
    await db.document.count({ where: { owner: member.id, kind: "badge" } }),
    1,
  );
  const rule = {
    title: "دیدار",
    threshold: 1,
    kind: "minutes",
    event: "visit",
    amount: 20,
    from: 0,
    to: 24,
    days: "0123456",
    start: "1403/01/01",
    end: "1410/01/01",
    stock: 3,
    cooldown: 0,
    window: 7,
    budget: 0,
  };
  const draft = await run(manager, "rule", rule);
  await run(manager, "rule", { ...rule, hash: draft.hash });
  const unfunded = {
    ...rule,
    days: "۰۱۲۳۴۵۶",
    kind: "coins",
    stack: true,
    amount: 90000000,
    budget: 90000000,
    audience: "تازه",
  };
  await run(manager, "rule", {
    ...unfunded,
    hash: (await run(manager, "rule", unfunded)).hash,
  });
  const guest = { role: "customer", id: "verified" };
  await db.customer.create({ data: { id: guest.id, fullName: "عضو تازه" } });
  await run(guest, "join", { alias: "بازیکن" });
  await inv("mission", 100000);
  const firstBuy = {
    invoiceId: "mission",
    token: (await run(guest, "qr", { paid: 0, promo: 0 })).token,
  };
  await run(worker, "settle", {
    ...firstBuy,
    hash: (await run(worker, "quote", firstBuy)).hash,
    cash: 100000,
  });
  assert.equal(
    await db.document.count({ where: { kind: "minutes", owner: guest.id } }),
    1,
  );
  await run(manager, "refund", {
    ...back,
    invoiceId: "mission",
    amount: 100000,
  });
  assert.equal(
    await db.document.count({
      where: { kind: "minutes", owner: guest.id, state: "active" },
    }),
    0,
  );
  assert.equal(
    await db.document.count({
      where: { kind: "unfunded", owner: guest.id, state: "void" },
    }),
    1,
  );
  check("attributed first subscription and reversal of unfunded mission");
  const imported = await run(manager, "preview", {
    ...csv,
    file: file("xlsx"),
  });
  assert(imported.rows.every((r: any) => r.duplicate));
  await assert.rejects(
    run(manager, "commit", {
      file: file("xlsx"),
      unit: "تومان",
      id: imported.id,
      hash: imported.hash,
      reason: "تکرار",
      confirm: true,
    }),
  );
  const invalid = await run(manager, "preview", {
    unit: "ریال",
    file: Buffer.from(
      "تاریخ,مبلغ,دسته,حساب\n1403/01/01,15,اجاره,بانک",
    ).toString("base64"),
  });
  assert(invalid.rows[0].error);
  assert.equal(
    (await run(manager, "draft", { owner, date: "1406/02/01" })).months.length,
    3,
  );
  check(
    "pass, shop, paid principal, mission, league, duplicate and fractional imports, baseline",
  );
  const secondExp = await run(worker, "expense", {
    amount: 47000,
    petty: 25000,
    category: "utility",
  });
  await run(manager, "return", {
    id: secondExp.id,
    version: 1,
    reason: "شرح خرید",
  });
  await run(worker, "resubmit", {
    id: secondExp.id,
    version: 2,
    note: "شرح اصلاحی",
    image: await receipt(192),
  });
  await run(manager, "approve", { id: secondExp.id, version: 3 });
  assert.equal(await balance(db, "expense:utility"), 47000);
  const rejected = await run(worker, "expense", {
    amount: 6000,
    petty: 6000,
    category: "other",
  });
  await run(manager, "reject", {
    id: rejected.id,
    version: 1,
    reason: "برگشت",
  });
  const pendingCase = await db.document.findFirstOrThrow({
    where: { kind: "case", owner },
  });
  await run(manager, "resolve", {
    owner,
    id: pendingCase.id,
    version: 1,
    reason: "برگشت به تنخواه",
  });
  assert.equal((await slip(db, owner)).reserved, 0);
  const invitee = { role: "customer", id: "invitee" };
  await db.customer.create({ data: { id: invitee.id, fullName: "دعوت‌شده" } });
  await run(invitee, "join", { alias: "دوست" });
  await run(invitee, "refer", { inviter: member.id });
  await assert.rejects(run(invitee, "refer", { inviter: actors[1].id }));
  await inv("referral", 100000);
  const refInput = {
    invoiceId: "referral",
    token: (await run(invitee, "qr")).token,
  };
  await run(worker, "settle", {
    ...refInput,
    hash: (await run(worker, "quote", refInput)).hash,
    cash: 100000,
  });
  assert.equal((await get(db, "ref:invitee"))?.state, "qualified");
  await run(manager, "refund", {
    ...back,
    invoiceId: "referral",
    amount: 100000,
  });
  assert.equal((await get(db, "ref:invitee"))?.state, "active");
  assert.equal((await get(db, "referral:invitee:1"))?.state, "void");
  await run(manager, "maintenance");
  assert.equal(
    (await db.promoLot.findUniqueOrThrow({ where: { id: "expired" } })).balance,
    0n,
  );
  const reversible = {
    unit: "تومان",
    file: Buffer.from(
      "تاریخ,مبلغ,دسته,حساب\n۱۴۰۳/۰۱/۰۱,78000,تبلیغ,بانک",
    ).toString("base64"),
  };
  const { id: fileId, hash: batchHash } = await run(
    manager,
    "preview",
    reversible,
  );
  await run(manager, "commit", {
    ...reversible,
    id: fileId,
    hash: batchHash,
    confirm: true,
    reason: "مرور",
  });
  await run(manager, "undo", { id: fileId, version: 1, reason: "اصلاح دسته" });
  assert.equal(await balance(db, "expense:marketing"), 0);
  const forecast = await run(manager, "ask", {
    question: "فروش",
    period: "week",
  });
  assert(forecast.text.includes("فروش"));
  const summaryResponse = await run(manager, "ask", {
    question: "جمع‌بندی",
    period: "day",
  });
  assert(
    summaryResponse.text.includes("ساعت فعال") &&
      summaryResponse.link.endsWith("period=day"),
  );
  await assert.rejects(run(manager, "ask", { question: "تغییر قیمت" }));
  await run(manager, "outage", {
    device: "d2",
    date: "1403-01-03",
    from: 12,
    to: 14,
    title: "تعمیر",
  });
  const ops = (await view(db, manager, {
    section: "growth",
    from: "1403-01-03",
    period: "day",
  })) as any;
  assert.equal(ops.stats.available, 58);
  assert((await run(manager, "evaluate", { id })).increment === null);
  check(
    "revisions, petty reconciliation, referral reversal, expiry, import undo, downtime, assistant",
  );
  const permit = await run(worker, "permission", {
    category: "repairs",
    amount: 750000,
    note: "تعمیر صندلی",
  });
  await run(manager, "approve", { id: permit.id, version: 1, reason: "ضروری" });
  await assert.rejects(
    run(manager, "proof", {
      id: permit.id,
      version: 2,
      amount: 750000,
      success: true,
    }),
  );
  const pre = { category: "repairs", amount: 700000, permission: permit.id };
  const bought = await run(worker, "expense", {
    ...pre,
    image: await receipt(77),
  });
  assert.equal(JSON.parse(bought.details).exception, false);
  const repeated = await run(worker, "expense", {
    ...pre,
    image: await receipt(158),
  });
  assert.equal(JSON.parse(repeated.details).mismatch, true);
  check("single-use prior purchase approval + exception review");
  // Only consented team members participate, even when several share a booking.
  await run(actors[1], "accept", { id: team.id, code: data(team).code });
  await run(actors[2], "accept", { id: team.id, code: data(team).code });
  const booking = await db.reservation.create({
    data: {
      deviceId: "d0",
      customerId: member.id,
      status: "confirmed",
      numberOfPlayers: 2,
      scheduledFor: new Date(),
    },
  });
  const shared = { reservation: booking.id, team: team.id };
  await assert.rejects(run(actors[1], "shareBooking", shared));
  await run(member, "shareBooking", shared);
  assert.equal(((await view(db, actors[3], {})) as any).groups.length, 0);
  await assert.rejects(
    run(actors[3], "joinBooking", { ...shared, version: 1, accept: true }),
  );
  await run(member, "joinBooking", { ...shared, version: 1, accept: true });
  await run(actors[1], "joinBooking", { ...shared, version: 2, accept: true });
  await assert.rejects(
    run(actors[2], "joinBooking", { ...shared, version: 3, accept: true }),
  );
  const splitInvoice = await inv("team-bill", 100001);
  await db.reservation.update({
    where: { id: booking.id },
    data: {
      status: "started",
      session: { connect: { id: splitInvoice.sessionId } },
    },
  });
  const groupInput = {
    invoiceId: splitInvoice.id,
    token: (await run(member, "qr")).token,
    team: true,
    cash: 100001,
  };
  const groupQuote = await run(worker, "quote", groupInput);
  assert.equal(groupQuote.group.count, 2);
  await run(actors[1], "joinBooking", { ...shared, version: 3, accept: false });
  await assert.rejects(
    run(worker, "settle", { ...groupInput, hash: groupQuote.hash }),
  );
  await run(actors[1], "joinBooking", { ...shared, version: 4, accept: true });
  const nextGroupQuote = await run(worker, "quote", groupInput);
  await run(worker, "settle", { ...groupInput, hash: nextGroupQuote.hash });
  const shares = await db.saleShare.findMany({
    where: { invoice: "team-bill" },
  });
  assert.deepEqual(shares.map((s) => Number(s.net)).sort(), [50000, 50001]);
  assert.equal(
    await db.sessionPlayer.count({
      where: { sessionId: splitInvoice.sessionId },
    }),
    2,
  );
  check(
    "team consent, revocation invalidates quote, capacity and split remainder",
  );
  const configInput = {
    start: local().toISODate(),
    guests: "1,1,1,1,1,1",
    entries: "1,1,1,1,1,1",
    advanceDays: "2,2,2,2,2,2",
    birthday: "500,500,500,500,500,500",
    priority: "1,2,3,4,5,6",
  };
  const proposed = await run(manager, "policy", configInput);
  await run(manager, "policy", { ...configInput, hash: proposed.hash });
  const person = actors[3];
  await db.customer.update({
    where: { id: person.id },
    data: { birthDate: new Date() },
  });
  await run(manager, "maintenance");
  await run(manager, "maintenance");
  assert.equal(
    await db.document.count({ where: { kind: "birthday", owner: person.id } }),
    1,
  );
  assert.equal((await summary(db, person.id)).perks.advanceDays, 2);
  const guestRequest = { type: "guests", note: "مهمان" };
  const admission = await run(person, "perk", guestRequest);
  await run(worker, "finish", { id: admission.id, version: 1 });
  await assert.rejects(run(person, "perk", guestRequest));
  await run(person, "perk", { type: "entries", note: "رقابت" });
  check("birthday once, monthly tier benefits and guest limit");
  const priorPay = await available();
  const adjustBonus = {
    id: bonus.id,
    version: 2,
    total: 1400000,
    reason: "بازنگری محاسبه",
  };
  await assert.rejects(run(worker, "correctBonus", adjustBonus));
  await run(manager, "correctBonus", adjustBonus, "bonus-delta");
  await run(manager, "correctBonus", adjustBonus, "bonus-delta");
  await assert.rejects(run(manager, "correctBonus", adjustBonus));
  assert.equal(await available(), priorPay - 100000);
  const cashCount = (await slip(db, owner)).petty;
  await assert.rejects(run(worker, "pettyCount", { actual: cashCount - 1 }));
  await run(worker, "pettyCount", { actual: cashCount });
  assert.equal((await slip(db, owner)).countDue, false);
  const over = await run(worker, "expense", {
    amount: cashCount + 10000,
    petty: cashCount + 10000,
    category: "other",
  });
  assert.equal(JSON.parse(over.details).gap, 10000);
  assert.equal(await balance(db, "petty:" + owner), 0);
  await assert.rejects(
    run(manager, "approve", {
      id: over.id,
      version: 1,
      reason: "موجودی ناکافی",
    }),
  );
  await run(manager, "reject", {
    id: over.id,
    version: 1,
    reason: "نیاز به تطبیق",
  });
  const discrepancy = await db.document.findFirstOrThrow({
    where: { kind: "case", state: "active", owner },
  });
  await run(manager, "resolve", {
    id: discrepancy.id,
    version: 1,
    owner,
    reason: "تطبیق وجه باقی‌مانده",
  });
  assert.equal((await slip(db, owner)).petty, cashCount);
  const itemExpense = await run(worker, "expense", {
    category: "asset",
    amount: 950000,
    petty: 450000,
  });
  const approveAsset = {
    id: itemExpense.id,
    version: 1,
    reason: "فاکتور خرید",
  };
  await assert.rejects(run(manager, "approve", approveAsset));
  await run(manager, "approve", {
    ...approveAsset,
    title: "نمونه",
    life: 36,
    residual: 1000,
  });
  assert.equal(
    (await db.asset.findFirstOrThrow({ where: { invoice: itemExpense.id } }))
      .cost,
    950000n,
  );
  assert.equal(await available(), priorPay + 400000);
  check(
    "weekly count, shortfall preservation, asset purchase and linked bonus delta",
  );
  const from = local().plus({ days: 1 }).startOf("day").plus({ hours: 14 });
  const reservation = await db.reservation.create({
    data: {
      deviceId: "d3",
      customerId: person.id,
      status: "started",
      scheduledFor: from.minus({ hours: 1 }).toJSDate(),
      endsAt: from.toJSDate(),
      durationMinutes: 60,
    },
  });
  const live = await db.session.create({
    data: {
      deviceId: "d3",
      tariffId: "t",
      createdById: owner,
      reservationId: reservation.id,
      players: { create: { customerId: person.id } },
    },
  });
  for (const name of ["آب", "سیب"])
    await db.menuItem.create({
      data: { id: name, name, price: 15000, stock: 1 },
    });
  const offer = {
    first: "آب",
    second: "سیب",
    price: 25001,
    title: "میان‌وعده",
  };
  await assert.rejects(run(worker, "combo", offer));
  const bundle = await run(manager, "combo", {
    ...offer,
    hash: (await run(manager, "combo", offer)).hash,
  });
  const station = await run(person, "station", { device: "d3" });
  assert.equal(station.combos[0].id, bundle.id);
  const orderInput = {
    session: live.id,
    id: bundle.id,
    version: 1,
    price: offer.price,
  };
  await assert.rejects(
    run(person, "requestCombo", { ...orderInput, price: 1 }),
  );
  await assert.rejects(run(member, "requestCombo", orderInput));
  const requests = await Promise.all([
    run(person, "requestCombo", orderInput),
    run(person, "requestCombo", orderInput),
  ]);
  await run(worker, "finish", { id: requests[0].id, version: 1 });
  await assert.rejects(
    run(worker, "finish", { id: requests[1].id, version: 1 }),
  );
  assert.equal(
    (
      await db.menuOrder.aggregate({
        where: { sessionId: live.id },
        _sum: { totalPrice: true },
      })
    )._sum.totalPrice,
    offer.price,
  );
  assert.equal(
    (await run(person, "station", { device: "d3" })).combos.length,
    0,
  );
  const extensionInput = {
    device: "d3",
    extend: station.extension.hash,
    nonce: randomUUID(),
  };
  await run(person, "station", extensionInput);
  const extendService = await db.document.findFirstOrThrow({
    where: { kind: "service", id: { startsWith: "extension:" + live.id } },
  });
  const hold = await db.reservation.create({
    data: {
      deviceId: "d3",
      status: "confirmed",
      scheduledFor: from.toJSDate(),
      endsAt: from.plus({ hours: 1 }).toJSDate(),
      slots: { create: { deviceId: "d3", startsAt: from.toJSDate() } },
    },
  });
  await assert.rejects(
    run(worker, "finish", { id: extendService.id, version: 1 }),
  );
  await db.reservation.update({
    where: { id: hold.id },
    data: { status: "canceled", slots: { deleteMany: {} } },
  });
  await run(worker, "finish", { id: extendService.id, version: 1 });
  assert.equal(
    (await db.reservation.findUniqueOrThrow({ where: { id: reservation.id } }))
      .durationMinutes,
    120,
  );
  await assert.rejects(
    run(worker, "finish", { id: extendService.id, version: 1 }),
  );
  check(
    "bundle stock, two competing orders, station authorization and extension conflict",
  );
  const bundleLine = await db.menuOrder.findFirstOrThrow({
    where: { sessionId: live.id },
  });
  assert.equal(
    await cancelCombo(db, { ...bundleLine, notes: "بسته قدیمی" }, worker.id),
    false,
  );
  assert.ok(
    await db.$transaction((tx) => cancelCombo(tx, bundleLine, worker.id)),
  );
  await assert.rejects(
    db.$transaction((tx) => cancelCombo(tx, bundleLine, worker.id)),
  );
  assert.equal(await db.menuOrder.count({ where: { sessionId: live.id } }), 0);
  assert.equal(
    await db.menuItem.count({
      where: { id: { in: [offer.first, offer.second] }, stock: 1 },
    }),
    2,
  );
  check(
    "bundle reversal restores both quantities once, preserving legacy notes",
  );
  const machine = await db.asset.findFirstOrThrow({
    where: { invoice: itemExpense.id },
  });
  const task = {
    id: machine.id,
    date: local().toISODate(),
    reason: "بازبینی دوره‌ای",
  };
  await assert.rejects(run(worker, "scheduleService", task));
  const reminder = await run(manager, "scheduleService", task);
  assert.ok(
    ((await view(db, manager, {})) as any).reminders.some(
      (x: any) => x.id === reminder.id,
    ),
  );
  const serviceProof = { ...task, service: reminder.id, version: 1 };
  await run(manager, "completeService", serviceProof);
  await assert.rejects(run(manager, "completeService", serviceProof));
  const oldSession = await db.session.create({
    data: {
      status: "ended",
      endedAt: new Date(),
      deviceId: "d1",
      tariffId: "t",
      createdById: owner,
      invoice: {
        create: {
          code: "oldSession-paid",
          status: "paid",
          itemsJson: "{}",
          totalAmount: 50000,
          paidAmount: 50000,
          payments: {
            create: { amount: 50000, method: "cash", createdById: owner },
          },
        },
      },
    },
  });
  const prior = await report(db, {});
  assert.ok(
    prior.legacy.bills.find((x) => x.session === oldSession.id)?.verified,
  );
  await db.payment.updateMany({
    where: { invoice: { sessionId: oldSession.id } },
    data: { status: "refunded" },
  });
  const hypothetical = await report(db, {
    futureOwner: "۱۴۵۰/۱/۱ ۱۰۰۰ | ۱۴۵۰/۳/۱ -۵۰۰",
    rate: 4000,
  });
  assert.equal(prior.legacy.revenue - hypothetical.legacy.revenue, 50000);
  assert.equal(prior.net, hypothetical.net);
  assert.equal(hypothetical.scenarios.owner!.net, prior.owner.net + 500);
  assert.equal(hypothetical.scenarios.project, null);
  await assert.rejects(report(db, { futureProject: "۱۴۰۰/۰۱/۰۱ ۱۰۰" }));
  const metrics = (
    (await view(db, manager, {
      section: "growth",
      overhead: 1000000,
      incremental: 2000000,
    })) as any
  ).review;
  assert.ok(metrics.refunds.length > 0);
  assert.equal(metrics.roi, (2000000 - metrics.cost) / metrics.cost);
  check(
    "service due, completion replay, historical reconciliation, separate forecast and club return",
  );
  const budgetBefore = await budget(db);
  assert.ok(budgetBefore.headroom >= 100);
  const guaranteed = {
    ...rule,
    kind: "coins",
    stock: 1,
    amount: 100,
    budget: 100,
    guaranteed: true,
    start: local().toISODate(),
    end: local(period().end).toISODate(),
  };
  const reservePreview = await run(manager, "rule", guaranteed);
  assert.equal(reservePreview.simulation.after, budgetBefore.headroom - 100);
  const funded = await run(manager, "rule", {
    ...guaranteed,
    hash: reservePreview.hash,
  });
  assert.equal((await budget(db)).reserved, 100);
  await assert.rejects(
    run(manager, "rule", { ...guaranteed, hash: reservePreview.hash }),
  );
  await run(manager, "pause", { id: funded.id, version: 1 });
  assert.equal((await budget(db)).headroom, budgetBefore.headroom);
  await run(manager, "pause", { id: funded.id, version: 2 });
  assert.equal((await budget(db)).reserved, 100);
  const noBudget = {
    ...guaranteed,
    amount: budgetBefore.headroom,
    budget: budgetBefore.headroom,
  };
  await assert.rejects(
    run(manager, "rule", {
      ...noBudget,
      hash: (await run(manager, "rule", noBudget)).hash,
    }),
  );
  await run(manager, "pause", { id: funded.id, version: 3 });
  check(
    "reserved mission budget, stale preview, pause, reactivation and overcommit",
  );
  const synthetic = new Excel.Workbook();
  const commonColumns = [
    "ردیف",
    "نام",
    "شماره همراه",
    "کنسول شماره",
    "ساعت شروع",
    "ساعت پایان",
    "تعداد دسته",
    "زمان",
  ];
  const sample = [
    1,
    "آزمایشی",
    "09120000000",
    "کنسول آزمایش",
    "13:00",
    "14:00",
    1,
    60,
  ];
  const older = synthetic.addWorksheet("لیست مشتریان", { state: "hidden" });
  older.addRow([
    ...commonColumns,
    "قدیم",
    "قابل پرداخت",
    "الف",
    "ب",
    "شماره دانشجویی",
    "ج",
    "پرداخت شده",
    "تخفیف",
    "تاریخ",
  ]);
  older.addRow([
    ...sample,
    0,
    500000,
    0,
    0,
    "123456789",
    null,
    500000,
    0,
    "۱۴۰۴/۱۰/۰۱",
  ]);
  const newer = synthetic.addWorksheet("لیست مشتریان ۲");
  newer.addRow([
    ...commonColumns,
    "قابل پرداخت",
    "شماره دانشجویی",
    "پرداخت شده",
    "تاریخ",
  ]);
  newer.addRow([...sample, 50000, null, 500000, "1405/03"]);
  newer.addRow([...sample, 50000, null, 0]);
  newer.addRow([null, null, null, null, null, null, null, 220000, 700000]);
  newer.addRow([null, null, null, null, null, null, null, { formula: "1/0" }]);
  for (const name of ["اطلاعات کنسول‌ها", "تخفیف‌ها", "پیشنهادات", "حساب"])
    synthetic.addWorksheet(name).addRow(["عنوان", "مبلغ"]);
  synthetic
    .getWorksheet("حساب")!
    .addRow(["کنترل", { formula: "500000", result: 500000 }]);
  const fileInput = {
    file: Buffer.from(await synthetic.xlsx.writeBuffer()).toString("base64"),
  };
  await assert.rejects(run(worker, "previewArchive", fileInput));
  await assert.rejects(view(db, worker, { section: "archive" }));
  await assert.rejects(view(db, member, { section: "archive" }));
  const beforeCount = await db.journalEntry.count();
  const reviewDraft = await run(manager, "previewArchive", fileInput);
  assert.equal(reviewDraft.summary.sheets[0].total, 50000);
  assert.equal(reviewDraft.summary.controlMatched, true);
  assert.equal(reviewDraft.summary.sheets[1].total, 500000);
  assert.equal(reviewDraft.summary.sheets[1].count, 2);
  assert.equal(reviewDraft.summary.sheets[1].unassigned, 1);
  assert.equal(reviewDraft.summary.sheets[1].zeros, 1);
  assert.deepEqual(reviewDraft.summary.sheets[1].tenfold, [2]);
  await assert.rejects(
    run(manager, "stageArchive", { ...fileInput, hash: "invalid" }),
  );
  const archiveInput = { ...fileInput, hash: reviewDraft.hash };
  await run(manager, "stageArchive", archiveInput);
  assert.equal((await run(manager, "stageArchive", archiveInput)).replay, true);
  const staged = (await view(db, manager, { section: "archive" })) as any;
  assert.equal(staged.versions.length, 1);
  assert.equal(staged.visits[0].rows[0].raw[2], "•••• 0000");
  assert.equal(staged.visits[0].rows[0].raw[12], "ثبت شده");
  assert.equal(await db.journalEntry.count(), beforeCount);
  check(
    "isolated archive, mixed units, control total, tenfold, empty formula, replay, masking and roles",
  );
  const bookFixture = new Excel.Workbook();
  const beginning = bookFixture.addWorksheet("قدیم");
  beginning.addRow([
    "ردیف",
    "تاریخ",
    "شرح",
    "محل",
    "بستانکار",
    "بدهکار",
    "مانده",
  ]);
  beginning.addRow([1, null, "واریز", "آزمایشی", 1000, "-", 1000]);
  beginning.addRow([2, null, null, null, null, null, 1000]);
  bookFixture.addWorksheet("خالی");
  const monthHeaders = [
    "تاریخ",
    "عنوان",
    "شرح",
    "نوع",
    "مبلغ پرداختی (ریال)",
    "مبلغ پرداختی (تومان)",
    "مبلغ واریزی (ریال)",
    "مبلغ واریزی (تومان)",
    "مانده/تراز بعد (تومان)",
    "تصویر رسید",
  ];
  const aBook = bookFixture.addWorksheet("اسفند ۱۴۰۴");
  aBook.addRow(monthHeaders);
  aBook.addRow([
    "۱۴۰۴/۱۲/۰۱",
    "بدهی ماه قبل",
    "",
    "واریز",
    0,
    0,
    1000,
    100,
    100,
  ]);
  aBook.addRow([
    "۱۴۰۴/۱۲/۰۳",
    "قبض",
    "آزمایشی",
    "پرداخت",
    1023,
    102.3,
    0,
    0,
    -2.3,
  ]);
  aBook.addRow(["مجموع", null, null, null, 1023, 102.3, 1000, 100, -2.3]);
  const bBook = bookFixture.addWorksheet("فروردین ۱۴۰۵");
  bBook.addRow([
    ...monthHeaders.slice(0, 4),
    "از محل",
    ...monthHeaders.slice(4),
  ]);
  bBook.addRow([
    "۱۴۰۵/۰۱/۰۱",
    "بدهی ماه قبل",
    "",
    "واریز",
    "-",
    0,
    0,
    -23,
    -2.3,
    -2.3,
  ]);
  bBook.addRow(["۱۴۰۵/۰۱/۰۲", "انتقال", "", "واریز", "-", 0, 0, 103, 10.3, 8]);
  bBook.addRow(["مجموع", null, null, null, null, 0, 0, 80, 8, 8]);
  const makeBook = async () => ({
    file: Buffer.from(await bookFixture.xlsx.writeBuffer()).toString("base64"),
  });
  const cashInput = await makeBook();
  const cashPreview = await run(manager, "previewArchive", cashInput);
  const cashSummary = cashPreview.summary;
  assert.deepEqual(
    [
      cashSummary.count,
      cashSummary.received,
      cashSummary.paid,
      cashSummary.closing,
      cashSummary.fractional,
      cashSummary.incomplete,
      cashSummary.controls,
    ],
    [3, 1103, 1023, 80, 2, 1, 4],
  );
  const cashSubmission = { ...cashInput, hash: cashPreview.hash };
  await run(manager, "stageArchive", cashSubmission);
  assert.equal(
    (await run(manager, "stageArchive", cashSubmission)).replay,
    true,
  );
  const readCash = { section: "archive", book: "cash" };
  await assert.rejects(view(db, worker, readCash));
  await assert.rejects(view(db, member, readCash));
  const cashView = (await view(db, manager, readCash)) as any;
  assert.equal(cashView.versions.length, 1);
  assert.equal(cashView.sheets[2].summary.opening, -23);
  assert.equal(
    ((await view(db, manager, { section: "archive" })) as any).versions.length,
    1,
  );
  bBook.getCell("J2").value = 0;
  await assert.rejects(run(manager, "previewArchive", await makeBook()));
  bBook.getCell("J2").value = -2.3;
  bBook.getCell("I3").value = 103;
  await assert.rejects(run(manager, "previewArchive", await makeBook()));
  assert.equal(await db.journalEntry.count(), beforeCount);
  check(
    "cashbook controls, negative carry, fractional toman, duplicate, column drift, isolation and roles",
  );
  const legacyQuery = { section: "archive", book: "database" };
  await assert.rejects(view(db, worker, legacyQuery));
  await assert.rejects(view(db, member, legacyQuery));
  const legacyTotals = (await view(db, manager, legacyQuery)) as any;
  assert.ok(legacyTotals.other.some((x: any) => x.session === oldSession.id));
  assert.equal(
    legacyTotals.count,
    legacyTotals.verified +
      legacyTotals.unpaid.length +
      legacyTotals.other.length,
  );
  check(
    "manager-only database reconciliation, distinct from spreadsheet and journal totals",
  );
  const entries = await db.journalEntry.findMany({ include: { lines: true } });
  for (const e of entries)
    assert.equal(
      e.lines.reduce((s, l) => s + l.amount, 0n),
      0n,
    );
  console.log(entries.length, "balanced journal entries");
  await db.setting.upsert({
    where: { key: "reservationPaymentProvider" },
    update: { value: '"mock"' },
    create: { key: "reservationPaymentProvider", value: '"mock"' },
  });
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
