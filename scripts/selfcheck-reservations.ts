// Self-check for the reservation engine: pure time/money helpers + DB flows
// against the dev DB. Creates its own fixtures (own tariff/platform/game/devices/
// customers) and deletes them at the end.
//   npx tsx scripts/selfcheck-reservations.ts

import assert from "node:assert/strict";
import { prisma } from "../src/lib/prisma";
import { getSettings } from "../src/lib/settings";
import {
  bookableDates,
  computeCancelSplit,
  computeDeposit,
  dateKey,
  findBusinessDate,
  formatClock,
  formatReservationWhen,
  generateSlots,
  resolveSlotRange,
  HOUR_MS,
} from "../src/lib/reservation-time";
import { GATEWAY_NOT_CONFIGURED } from "../src/lib/reservation-gateway";
import {
  SLOT_TAKEN,
  SLOT_GONE,
  getAvailability,
  listPlatformGames,
  quoteReservation,
  markNoShowCore,
  createManualReservationCore,
  syncReservationStatuses,
  createOnlineReservation,
  startDepositPaymentCore,
  settlePaymentCallback,
  cancelReservationByCustomer,
  claimCheckIn,
  revertCheckIn,
  markRefundCompletedCore,
} from "../src/lib/reservations";

const H = { reservationOpenTime: "10:00", reservationCloseTime: "02:00" };

function pureChecks() {
  const slots = generateSlots("2026-10-10", H);
  assert.equal(slots.length, 16, "10:00→02:00 gives 16 slots");
  assert.equal(slots[0].getHours(), 10);
  assert.equal(slots[15].getHours(), 1);
  assert.equal(dateKey(slots[15]), "2026-10-11", "last slot is after midnight");
  assert.ok(formatClock(slots[15], "2026-10-10").endsWith("بامداد"));
  assert.ok(!formatClock(slots[0], "2026-10-10").includes("بامداد"));
  assert.deepEqual(
    generateSlots("2026-10-10", { reservationOpenTime: "10:30", reservationCloseTime: "12:00" }).map((d) => d.getHours()),
    [11],
    "only whole hours fully inside the window",
  );

  // Canonicalization
  assert.equal(resolveSlotRange("2026-10-10", new Date(slots[2].getTime() + 30 * 60_000), 1, H), null, "misaligned start");
  assert.equal(resolveSlotRange("2026-10-10", slots[14], 3, H), null, "range past close");
  assert.equal(resolveSlotRange("2026-10-10", new Date(2026, 9, 10, 9), 1, H), null, "before open");
  assert.equal(resolveSlotRange("2026-10-10", slots[13], 3, H)?.length, 3, "23:00–02:00 is valid");
  assert.equal(findBusinessDate(slots[15], H), "2026-10-10", "01:00 belongs to the previous business day");
  assert.equal(findBusinessDate(new Date(2026, 9, 11, 3), H), null, "03:00 is outside any window");

  // "امشب" rule
  const tonight = bookableDates(new Date(2026, 9, 11, 1, 30), { ...H, reservationDaysAhead: 7 });
  assert.equal(tonight[0].date, "2026-10-10");
  assert.ok(tonight[0].isTonight && tonight[0].label.startsWith("امشب"));
  assert.equal(tonight.length, 8);
  assert.equal(bookableDates(new Date(2026, 9, 11, 9), { ...H, reservationDaysAhead: 7 }).length, 7);

  const when = formatReservationWhen({ businessDate: "2026-10-10", scheduledFor: slots[12], endsAt: new Date(slots[14].getTime() + HOUR_MS) });
  assert.ok(when.includes("، ساعت ۲۲:۰۰ تا ") && !when.includes("·") && when.endsWith("بامداد"), when);

  // Money
  assert.equal(computeDeposit(200_000, 30), 60_000);
  assert.equal(computeDeposit(12_345, 30), 4_000);
  assert.equal(computeDeposit(1_500, 30), 1_000, "minimum 1,000");
  assert.equal(computeDeposit(800, 30), 800, "never above the estimate");
  assert.equal(computeDeposit(100_000, 0), 0);
  assert.deepEqual(computeCancelSplit(60_000, 20), { forfeit: 12_000, refund: 48_000 });
  assert.deepEqual(computeCancelSplit(60_000, 0), { forfeit: 0, refund: 60_000 });
  console.log("✓ pure helpers");
}

async function main() {
  pureChecks();

  const tag = "selfcheck-" + Date.now();
  const phone = () => "0999" + String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
  const actor = await prisma.user.findFirst({ orderBy: { createdAt: "asc" } });
  assert.ok(actor, "need a staff user (run the seed)");

  const tariff = await prisma.tariff.create({
    data: { name: tag, hourlyRate: 100_000, billingUnit: 60, roundingRule: "up", isDefault: false, active: true },
  });
  const platform = await prisma.platform.create({ data: { name: tag, shortName: "SC", tariffId: tariff.id } });
  const game = await prisma.game.create({ data: { title: tag, maxPlayers: 4 } });
  const mkDevice = (n: number) =>
    prisma.device.create({
      data: {
        name: `${tag}-${n}`,
        label: `SC${n}`,
        platformId: platform.id,
        maxPlayers: 4,
        depositPercent: 30,
        sortOrder: 9999,
        games: { create: { gameId: game.id } },
      },
    });
  const dev1 = await mkDevice(1);
  const dev2 = await mkDevice(2);
  // Mixed capacity: a bigger, deposit-free device; game2 runs on dev1 (4) and dev3 (6).
  const game2 = await prisma.game.create({ data: { title: tag + "-big", maxPlayers: 8 } });
  const dev3 = await prisma.device.create({
    data: {
      name: `${tag}-3`,
      label: "SC3",
      platformId: platform.id,
      maxPlayers: 6,
      depositPercent: 0,
      sortOrder: 9999,
      games: { create: { gameId: game2.id } },
    },
  });
  await prisma.deviceGame.create({ data: { deviceId: dev1.id, gameId: game2.id } });
  const mkCustomer = (n: string) => prisma.customer.create({ data: { fullName: `${tag} ${n}`, phone: phone() } });
  const A = await mkCustomer("A");
  const B = await mkCustomer("B");
  const C = await mkCustomer("C");
  const D = await mkCustomer("D");

  try {
    const s = await getSettings();
    const now = new Date();
    const date = bookableDates(now, s).filter((d) => !d.isTonight)[3].date;
    const slots = generateSlots(date, s);
    assert.ok(slots.length >= 10, "need ≥10 slots on the fixture day");
    const at = (i: number) => slots[i].toISOString();
    const book = (c: { id: string; fullName: string; phone: string | null }, deviceId: string, i: number, hours: number) =>
      createOnlineReservation(c, { deviceId, gameId: game.id, startsAt: at(i), hours, players: 1 });
    const get = (id: string) => prisma.reservation.findUniqueOrThrow({ where: { id } });
    const slotCount = (id: string) => prisma.reservationSlot.count({ where: { reservationId: id } });
    const wallet = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).walletBalance;
    const pay = async (customerId: string, id: string) => {
      const res = await startDepositPaymentCore(customerId, id);
      assert.ok(res.ok, JSON.stringify(res));
      const p = await prisma.reservationPayment.findFirstOrThrow({ where: { reservationId: id, status: "pending" } });
      assert.equal(res.redirectUrl, "/pay/mock/" + p.token);
      await prisma.reservationPayment.update({ where: { id: p.id }, data: { gatewayState: "paid" } });
      return p.token;
    };

    // Misaligned start rejected by the engine too
    const bad = await createOnlineReservation(A, { deviceId: dev1.id, gameId: game.id, startsAt: new Date(slots[4].getTime() + 60_000).toISOString(), hours: 1, players: 1 });
    assert.ok(!bad.ok);

    // ── Double booking: two customers race for the same device/hours ──
    const race = await Promise.all([book(A, dev1.id, 4, 2), book(B, dev1.id, 4, 2)]);
    const winners = race.filter((r) => r.ok);
    assert.equal(winners.length, 1, "exactly one booking wins: " + JSON.stringify(race));
    const loser = race.find((r) => !r.ok) as { ok: false; error: string };
    console.log("  race loser:", loser.error === SLOT_TAKEN ? "SLOT_TAKEN (unique constraint)" : "pre-check");
    // Deterministic unique-constraint check: a hand-written duplicate slot row.
    const winner = winners[0] as { ok: true; reservationId: string; next: string };
    const winnerC = race[0].ok ? A : B;
    await assert.rejects(
      prisma.reservationSlot.create({ data: { deviceId: dev1.id, startsAt: slots[4], reservationId: winner.reservationId } }),
      (e: { code?: string; meta?: { target?: unknown } }) => {
        assert.equal(e.code, "P2002");
        assert.match(String(e.meta?.target), /startsAt/);
        return true;
      },
    );
    // Second sequential attempt gets the user-facing error.
    const again = await book(C, dev1.id, 5, 1);
    assert.ok(!again.ok);
    console.log("✓ double booking blocked");

    // ── Deposit + callback idempotency ──
    let r1 = await get(winner.reservationId);
    assert.equal(r1.status, "pending_payment");
    assert.equal(r1.estimatedAmount, 200_000);
    assert.equal(r1.depositAmount, 60_000);
    assert.equal(winner.next, `/reserve/checkout/${r1.id}`);
    assert.equal(await slotCount(r1.id), 2);
    const tok1 = await pay(winnerC.id, r1.id);
    const loc1 = await settlePaymentCallback(tok1);
    const loc2 = await settlePaymentCallback(tok1);
    assert.equal(loc1, `/account/reservations/${r1.id}?just=paid`);
    assert.equal(loc2, loc1);
    r1 = await get(r1.id);
    assert.equal(r1.status, "confirmed");
    assert.equal(r1.depositStatus, "paid");
    assert.equal(r1.depositIsTest, true);
    assert.equal(await prisma.reservationPayment.count({ where: { reservationId: r1.id, status: "completed" } }), 1);
    assert.equal(await prisma.activityLog.count({ where: { entityId: r1.id, action: "reservation.payment" } }), 1);
    console.log("✓ callback idempotent");

    // ── Hold expiry releases slots; paid after expiry with slot taken → system cancel + refund ──
    const rb = await book(C, dev2.id, 6, 1);
    assert.ok(rb.ok);
    const tokB = await pay(C.id, rb.reservationId);
    await prisma.reservation.update({ where: { id: rb.reservationId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await syncReservationStatuses(prisma, new Date());
    let rbRow = await get(rb.reservationId);
    assert.equal(rbRow.status, "expired");
    assert.equal(rbRow.depositStatus, "none");
    assert.equal(await slotCount(rb.reservationId), 0, "expired hold released its slot");
    const rd = await book(D, dev2.id, 6, 1); // someone else takes the hour
    assert.ok(rd.ok, JSON.stringify(rd));
    await settlePaymentCallback(tokB);
    rbRow = await get(rb.reservationId);
    assert.equal(rbRow.status, "canceled");
    assert.equal(rbRow.canceledBy, "system");
    const pB = await prisma.reservationPayment.findUniqueOrThrow({ where: { token: tokB } });
    assert.equal(pB.status, "refunded", "mock refund settles immediately");
    assert.equal((await get(rd.reservationId)).status, "pending_payment", "the other booking is untouched");
    console.log("✓ late payment with lost slot → system cancel + refund");

    // Paid after expiry with the slot still free → re-created and confirmed.
    const tokD = await pay(D.id, rd.reservationId);
    await prisma.reservation.update({ where: { id: rd.reservationId }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await syncReservationStatuses(prisma, new Date());
    await settlePaymentCallback(tokD);
    assert.equal((await get(rd.reservationId)).status, "confirmed");
    assert.equal(await slotCount(rd.reservationId), 1);
    console.log("✓ late payment with free slot → confirmed");

    // ── Customer cancel: snapshot penalty split + wallet refund (real deposit) ──
    await prisma.reservation.update({
      where: { id: rd.reservationId },
      data: { depositIsTest: false, cancelPenaltyPercent: 20, cancelDeadlineHours: 3 },
    });
    const depD = (await get(rd.reservationId)).depositAmount;
    const w0 = await wallet(D.id);
    const cD = await cancelReservationByCustomer(D.id, rd.reservationId, { refundMethod: "wallet" });
    assert.ok(cD.ok, JSON.stringify(cD));
    const split = computeCancelSplit(depD, 20);
    assert.equal(cD.forfeitedAmount, split.forfeit);
    assert.equal(cD.refundAmount, split.refund);
    assert.equal(await wallet(D.id), w0 + split.refund);
    const rdRow = await get(rd.reservationId);
    assert.equal(rdRow.depositStatus, "refunded");
    assert.equal(rdRow.refundStatus, "completed");
    assert.equal(await slotCount(rd.reservationId), 0);
    assert.ok(!(await cancelReservationByCustomer(D.id, rd.reservationId)).ok, "second cancel refused");
    assert.equal(await wallet(D.id), w0 + split.refund, "no double refund");
    assert.ok(!(await cancelReservationByCustomer(A.id === winnerC.id ? B.id : A.id, r1.id)).ok, "not the owner");
    console.log("✓ customer cancel split + wallet refund");

    // Card refund → pending until staff marks it done.
    const rc = await book(D, dev2.id, 8, 1);
    assert.ok(rc.ok);
    await settlePaymentCallback(await pay(D.id, rc.reservationId));
    await prisma.reservation.update({ where: { id: rc.reservationId }, data: { depositIsTest: false, cancelPenaltyPercent: 0 } });
    assert.ok(!(await cancelReservationByCustomer(D.id, rc.reservationId, { refundMethod: "card", refundDestination: "123" })).ok);
    const cc = await cancelReservationByCustomer(D.id, rc.reservationId, { refundMethod: "card", refundDestination: "۶۰۳۷-۹۹۷۵-۱۲۳۴-۵۶۷۸" });
    assert.ok(cc.ok && cc.refundStatus === "pending", JSON.stringify(cc));
    assert.equal((await get(rc.reservationId)).refundDestination, "6037997512345678");
    assert.ok((await markRefundCompletedCore(actor.id, rc.reservationId, "TRK-1")).ok);
    assert.ok(!(await markRefundCompletedCore(actor.id, rc.reservationId, "TRK-1")).ok, "refund marked once");
    assert.equal((await get(rc.reservationId)).depositStatus, "refunded");
    console.log("✓ card refund flow");

    // ── Check-in: wallet credited exactly once; never for test deposits ──
    await prisma.reservation.update({ where: { id: r1.id }, data: { depositIsTest: false } });
    const wc0 = await wallet(winnerC.id);
    const inWindow = new Date(r1.scheduledFor.getTime() + 5 * 60_000);
    const k1 = await claimCheckIn(actor.id, r1.id, { requireFreeDevice: false }, inWindow);
    assert.ok(k1.ok, JSON.stringify(k1));
    assert.equal(await wallet(winnerC.id), wc0 + r1.depositAmount);
    assert.ok(!(await claimCheckIn(actor.id, r1.id, { requireFreeDevice: false }, inWindow)).ok, "second check-in refused");
    assert.equal(await wallet(winnerC.id), wc0 + r1.depositAmount, "credited once");
    await revertCheckIn(k1.claim, actor.id);
    assert.equal(await wallet(winnerC.id), wc0, "revert undoes the credit");
    assert.equal((await get(r1.id)).status, "confirmed");
    assert.ok((await claimCheckIn(actor.id, r1.id, { requireFreeDevice: false }, inWindow)).ok);
    assert.equal(await wallet(winnerC.id), wc0 + r1.depositAmount);
    assert.equal((await get(r1.id)).depositStatus, "applied");

    const rt = await book(A.id === winnerC.id ? B : A, dev1.id, 9, 1);
    assert.ok(rt.ok, JSON.stringify(rt));
    const rtOwner = A.id === winnerC.id ? B : A;
    await settlePaymentCallback(await pay(rtOwner.id, rt.reservationId));
    const rtRow = await get(rt.reservationId);
    assert.equal(rtRow.depositIsTest, true);
    const wt0 = await wallet(rtOwner.id);
    assert.ok((await claimCheckIn(actor.id, rt.reservationId, { requireFreeDevice: false }, rtRow.scheduledFor)).ok);
    assert.equal(await wallet(rtOwner.id), wt0, "test deposit never credits the wallet");
    assert.equal((await get(rt.reservationId)).depositStatus, "applied");
    console.log("✓ check-in credit once, never for test deposits");

    // ── Players cap = largest device; small devices filtered per player count ──
    const cards = await listPlatformGames(platform.id);
    assert.equal(cards.find((g) => g.id === game2.id)?.playersCap, 6, "cap from the 6-player device");
    assert.equal(cards.find((g) => g.id === game.id)?.playersCap, 4);
    const av6 = await getAvailability({ platformId: platform.id, gameId: game2.id, date, players: 6 });
    assert.ok(av6.ok, JSON.stringify(av6));
    assert.equal(av6.playersCap, 6);
    assert.equal(av6.players, 6);
    assert.deepEqual(av6.devices.map((d) => d.id), [dev3.id], "4-player device hidden for 6 players");
    const av2 = await getAvailability({ platformId: platform.id, gameId: game2.id, date, players: 2 });
    assert.ok(av2.ok);
    assert.deepEqual(new Set(av2.devices.map((d) => d.id)), new Set([dev1.id, dev3.id]));
    console.log("✓ players cap uses the largest device");

    // ── Own pending hold stays selectable; identical re-selection → same checkout ──
    const hc = await book(C, dev1.id, 7, 1);
    assert.ok(hc.ok, JSON.stringify(hc));
    const slotOf = (a: Awaited<ReturnType<typeof getAvailability>>) =>
      a.ok ? a.devices.find((d) => d.id === dev1.id)!.slots.find((x) => x.startsAt === at(7))! : null;
    const mine = slotOf(await getAvailability({ platformId: platform.id, gameId: game.id, date }, new Date(), C.id));
    assert.ok(mine?.available && mine.ownHold, JSON.stringify(mine));
    const theirs = slotOf(await getAvailability({ platformId: platform.id, gameId: game.id, date }, new Date(), D.id));
    assert.ok(theirs && !theirs.available && theirs.reason === "رزرو شده" && !theirs.ownHold, JSON.stringify(theirs));
    const sameHold = await book(C, dev1.id, 7, 1);
    assert.ok(sameHold.ok && sameHold.reservationId === hc.reservationId, "identical selection resumes the hold");
    console.log("✓ own hold selectable");

    // ── Gateway unusable: deposit bookings refused before any hold; deposit-0 still books ──
    const env = process.env as Record<string, string | undefined>;
    const prevEnv = { NODE_ENV: env.NODE_ENV, ALLOW_MOCK_GATEWAY: env.ALLOW_MOCK_GATEWAY };
    env.NODE_ENV = "production";
    delete env.ALLOW_MOCK_GATEWAY;
    try {
      const q = await quoteReservation({ deviceId: dev2.id, gameId: game.id, startsAt: at(9), hours: 1, players: 1 }, new Date(), A.id);
      assert.ok(!q.ok && q.error.startsWith(GATEWAY_NOT_CONFIGURED), JSON.stringify(q));
      const g = await book(A, dev2.id, 9, 1);
      assert.ok(!g.ok && g.error.startsWith(GATEWAY_NOT_CONFIGURED), JSON.stringify(g));
      assert.equal(await prisma.reservationSlot.count({ where: { deviceId: dev2.id, startsAt: slots[9] } }), 0, "no hold created");
      const free = await createOnlineReservation(A, { deviceId: dev3.id, gameId: game2.id, startsAt: at(2), hours: 1, players: 5 });
      assert.ok(free.ok && free.next.includes("just=confirmed"), JSON.stringify(free));
      assert.equal((await get(free.reservationId)).status, "confirmed");
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete env[k];
        else env[k] = v;
      }
    }
    console.log("✓ no gateway → deposit booking refused early, deposit-0 confirmed");

    // ── No-show undo: re-takes released hours; refused when one was rebooked ──
    const ns = await book(D, dev2.id, 1, 3);
    assert.ok(ns.ok, JSON.stringify(ns));
    await settlePaymentCallback(await pay(D.id, ns.reservationId));
    const nsRow = await get(ns.reservationId);
    assert.equal(nsRow.status, "confirmed");
    const grace = s.reservationNoShowGraceMinutes;
    assert.ok(grace < 55, "fixture assumes the no-show grace is under an hour");
    const noShowAt = new Date(nsRow.scheduledFor.getTime() + (grace + 2) * 60_000);
    assert.ok((await markNoShowCore(actor.id, ns.reservationId, noShowAt)).ok);
    assert.equal(await slotCount(ns.reservationId), 1, "hours after the no-show were released");
    const undoAt = new Date(noShowAt.getTime() + 60_000);
    const k2 = await claimCheckIn(actor.id, ns.reservationId, { requireFreeDevice: false }, undoAt);
    assert.ok(k2.ok, JSON.stringify(k2));
    assert.equal(k2.claim.restoredSlots.length, 2);
    assert.equal(await slotCount(ns.reservationId), 3, "undo re-took the released hours");
    await revertCheckIn(k2.claim, actor.id);
    assert.equal(await slotCount(ns.reservationId), 1, "revert releases them again");
    assert.equal((await get(ns.reservationId)).status, "no_show");
    const blk = await createManualReservationCore(actor.id, { deviceId: dev2.id, startsAt: at(3), hours: 1, players: 1, block: true });
    assert.ok(blk.ok, JSON.stringify(blk));
    const k3 = await claimCheckIn(actor.id, ns.reservationId, { requireFreeDevice: false }, undoAt);
    assert.ok(!k3.ok, "undo refused when a released hour was rebooked");
    const nsAfter = await get(ns.reservationId);
    assert.equal(nsAfter.status, "no_show", "rolled back");
    assert.equal(nsAfter.depositStatus, "forfeited");
    assert.equal(await slotCount(ns.reservationId), 1);
    console.log("✓ no-show undo restores slots / refuses when taken");

    // ── A hold inside the lead time can't be extended/paid; a late payment is refunded ──
    const lh = await book(B, dev2.id, 5, 1);
    assert.ok(lh.ok, JSON.stringify(lh));
    const tokL = await pay(B.id, lh.reservationId);
    const soon = Date.now() + s.reservationMinLeadMinutes * 60_000 - 60_000;
    await prisma.reservation.update({
      where: { id: lh.reservationId },
      data: { scheduledFor: new Date(soon), endsAt: new Date(soon + HOUR_MS), holdExpiresAt: new Date(Date.now() + 2 * HOUR_MS) },
    });
    const late = await startDepositPaymentCore(B.id, lh.reservationId);
    assert.ok(!late.ok && late.error === SLOT_GONE && late.retryUrl, JSON.stringify(late));
    await prisma.reservation.update({ where: { id: lh.reservationId }, data: { scheduledFor: new Date(Date.now() - 60_000) } });
    await settlePaymentCallback(tokL);
    const lhRow = await get(lh.reservationId);
    assert.equal(lhRow.status, "canceled", "paid after start → not confirmed");
    assert.equal(lhRow.canceledBy, "system");
    assert.equal((await prisma.reservationPayment.findUniqueOrThrow({ where: { token: tokL } })).status, "refunded");
    assert.equal(await slotCount(lh.reservationId), 0);
    console.log("✓ late hold not payable; late payment refunded");

    console.log("\nALL RESERVATION CHECKS PASSED");
  } finally {
    const devices = [dev1.id, dev2.id, dev3.id];
    const ids = (await prisma.reservation.findMany({ where: { deviceId: { in: devices } }, select: { id: true } })).map((r) => r.id);
    await prisma.activityLog.deleteMany({ where: { entityType: "Reservation", entityId: { in: ids } } });
    await prisma.reservation.deleteMany({ where: { id: { in: ids } } });
    await prisma.customer.deleteMany({ where: { id: { in: [A.id, B.id, C.id, D.id] } } });
    await prisma.device.deleteMany({ where: { id: { in: devices } } });
    await prisma.game.deleteMany({ where: { id: { in: [game.id, game2.id] } } });
    await prisma.platform.delete({ where: { id: platform.id } });
    await prisma.tariff.delete({ where: { id: tariff.id } });
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
