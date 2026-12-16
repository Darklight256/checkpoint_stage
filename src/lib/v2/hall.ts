import type { Document } from "@prisma/client";
import {
  DB,
  Actor,
  Input,
  add,
  check,
  data,
  get,
  local,
  num,
  role,
  str,
  policy,
  digest,
  revise,
  allocate,
  notify,
  json,
} from "./core";
import { priceSession } from "../session-pricing";
export async function makeCombo(db: DB, a: Actor, p: Input) {
  role(a, "manager");
  const ids = [str(p.first), str(p.second)];
  const items = await db.menuItem.findMany({
    where: { id: { in: ids }, active: true },
    orderBy: { id: "asc" },
  });
  check(items.length === 2, "دو قلم متفاوت فعال انتخاب کنید");
  const menuPrice = items.reduce((s, x) => s + num(x.price, 1), 0);
  const spec = {
    title: str(p.title),
    price: num(p.price, 1, menuPrice),
    items: items.map((x) => x.id),
    names: items.map((x) => x.name),
    menuPrice,
  };
  const hash = digest(json(spec));
  if (!p.hash) return { hash, ...spec };
  check(hash === p.hash, "قیمت تغییر کرده است", 409);
  return add(db, "combo", a.id, spec);
}
export async function combos(db: DB) {
  const available = new Set(
    (
      await db.menuItem.findMany({
        where: { active: true, OR: [{ stock: null }, { stock: { gt: 0 } }] },
        select: { id: true },
      })
    ).map((x) => x.id),
  );
  const all = await db.document.findMany({
    where: { kind: "combo", state: "active" },
  });
  return all
    .filter((x) => data(x).items.every((i: string) => available.has(i)))
    .map((x) => ({
      id: x.id,
      version: x.version,
      title: data(x).title,
      price: data(x).price,
      names: data(x).names,
    }));
}
export async function requestCombo(db: DB, owner: string, p: Input) {
  const session = await db.session.findFirst({
    where: {
      id: str(p.session),
      status: { in: ["active", "paused"] },
      players: { some: { customerId: owner } },
    },
    include: { device: true },
  });
  check(session, "نشست مرتبط پیدا نشد", 403);
  const combo = (await combos(db)).find((x) => x.id === p.id);
  check(
    combo &&
      combo.version === num(p.version) &&
      combo.price === num(p.price, 1),
    "بسته یا قیمت تغییر کرده است",
    409,
  );
  return add(db, "service", owner, {
    session: session.id,
    station: session.device.label,
    title: combo.title + " • " + combo.price.toLocaleString("fa-IR") + " تومان",
    combo,
  });
}
// Do not let a changed tariff or a newly booked slot invalidate the promise silently.
export async function extension(db: DB, sessionId: string, owner: string) {
  const session = await db.session.findFirst({
    where: {
      id: sessionId,
      status: "active",
      players: { some: { customerId: owner } },
    },
    include: { reservation: true, tariff: true, device: true, pauses: true },
  });
  const booking = session?.reservation;
  if (
    !session ||
    !booking ||
    booking.customerId !== owner ||
    booking.status !== "started" ||
    !booking.endsAt ||
    booking.endsAt <= new Date() ||
    session.device.status === "out_of_service"
  )
    return null;
  const from = booking.endsAt,
    until = new Date(+from + 3600000),
    cfg = await policy(db, from);
  const time = local(from);
  if (
    time.minute ||
    time.second ||
    time.millisecond ||
    time.hour < cfg.open ||
    time.hour >= cfg.close
  )
    return null;
  const deviceId = session.deviceId;
  if (
    (await db.reservationSlot.count({ where: { deviceId, startsAt: from } })) ||
    (await db.reservation.count({
      where: {
        deviceId,
        id: { not: booking.id },
        status: { in: ["pending", "pending_payment", "confirmed", "started"] },
        scheduledFor: { lt: until },
        endsAt: { gt: from },
      },
    })) ||
    (await db.document.count({
      where: {
        OR: [{ kind: "holiday" }, { kind: "outage", owner: deviceId }],
        at: { lt: until },
        until: { gt: from },
      },
    }))
  )
    return null;
  const cost = (now: Date) =>
    priceSession({
      ...session,
      manualMinutes: null,
      now,
      deviceCategory: session.device.category,
    }).total;
  const price = num(cost(until) - cost(from), 0);
  const result = { from, until, price, deviceId, booking: booking.id };
  return {
    ...result,
    hash: digest(json([result, session.tariff, session.numberOfPlayers])),
  };
}
export async function finishService(db: DB, a: Actor, d: Document, p: Input) {
  const v = data(d);
  if (p.reject === true) {
    await revise(db, d, p.version, "rejected", {
      ...v,
      actor: a.id,
      reason: str(p.reason),
    });
    await notify(
      db,
      "rejected:" + d.id,
      d.owner,
      "درخواست انجام نشد • " + str(p.reason),
    );
    return;
  }
  if (v.combo) {
    v.lines = [];
    const row = await get(db, v.combo.id),
      spec = data(row);
    check(
      row?.kind === "combo" &&
        row.state === "active" &&
        row.version === v.combo.version &&
        spec.price === v.combo.price,
      "بسته تغییر کرده است",
      409,
    );
    check(
      await db.session.count({
        where: {
          id: v.session,
          status: { in: ["active", "paused"] },
          players: { some: { customerId: d.owner } },
        },
      }),
      "نشست معتبر نیست",
      409,
    );
    const items = await db.menuItem.findMany({
      where: { id: { in: spec.items }, active: true },
      orderBy: { id: "asc" },
    });
    check(items.length === 2, "بسته در دسترس نیست", 409);
    const prices = allocate(
      spec.price,
      items.map((x) => num(x.price, 1)),
    );
    for (const [i, item] of items.entries()) {
      if (item.stock !== null)
        check(
          (
            await db.menuItem.updateMany({
              where: { id: item.id, stock: { gt: 0 } },
              data: { stock: { decrement: 1 } },
            })
          ).count,
          "موجودی بسته تمام شده است",
          409,
        );
      const line = await db.menuOrder.create({
        data: {
          sessionId: v.session,
          menuItemId: item.id,
          quantity: 1,
          unitPrice: prices[i],
          totalPrice: prices[i],
          notes: "بسته " + d.id,
        },
      });
      v.lines.push(line.id);
    }
  }
  if (v.extension) {
    const offer = await extension(db, v.session, d.owner);
    check(
      offer && offer.hash === v.extension.hash,
      "بازه یا تعرفه تمدید تغییر کرده است",
      409,
    );
    await db.reservationSlot.create({
      data: {
        reservationId: offer.booking,
        deviceId: offer.deviceId,
        startsAt: offer.from,
      },
    });
    await db.reservation.update({
      where: { id: offer.booking, endsAt: offer.from, status: "started" },
      data: {
        endsAt: offer.until,
        durationMinutes: { increment: 60 },
        estimatedAmount: { increment: offer.price },
      },
    });
  }
  await revise(db, d, p.version, "fulfilled", { ...v, actor: a.id });
  await notify(
    db,
    "finished:" + d.id,
    d.owner,
    "درخواست انجام شد • " + v.title,
  );
}

// Notes on legacy menu lines are free text. Only reverse the exact pair
// recorded in the fulfilled service, inside the caller's open-session transaction.
export async function cancelCombo(
  db: DB,
  order: { id: string; sessionId: string; notes: string | null },
  actor: string,
) {
  const prefix = "بسته ";
  if (!order.notes?.startsWith(prefix)) return false;
  const row = await get(db, order.notes.slice(prefix.length));
  const v = data(row);
  if (
    !row ||
    row.kind !== "service" ||
    !v.combo ||
    v.session !== order.sessionId ||
    !v.lines?.includes(order.id)
  )
    return false;
  check(row.state === "fulfilled", "این سفارش قبلاً برگشت داده شده است", 409);
  const lines = await db.menuOrder.findMany({
    where: { id: { in: v.lines }, sessionId: order.sessionId },
    include: { menuItem: true },
  });
  check(lines.length === 2, "بسته ناقص است", 409);
  await revise(db, row, row.version, "canceled", { ...v, canceledBy: actor });
  const removed = await db.menuOrder.deleteMany({
    where: { id: { in: v.lines }, sessionId: order.sessionId },
  });
  check(removed.count === 2, "اقلام بسته تغییر کرده‌اند", 409);
  for (const line of lines)
    if (line.menuItem.stock != null)
      await db.menuItem.update({
        where: { id: line.menuItemId },
        data: { stock: { increment: line.quantity } },
      });
  await notify(
    db,
    "undo:" + row.id,
    row.owner,
    "بسته از صورتحساب حذف شد • " + v.title,
  );
  return true;
}
