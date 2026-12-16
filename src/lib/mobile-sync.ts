import {recognize} from "./v2/club"
import {enabled,check,wallet} from "./v2/core"
import {randomUUID} from "crypto"
// Applies offline actions queued by the worker app. Every action carries a
// client-generated `clientRef` so re-sending the queue is idempotent.

import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { priceSession } from "./session-pricing";
import { nextInvoiceCode, withInvoiceCodeRetry } from "./invoice-code";
import { invoiceStatus, reservationDepositApplied } from "./invoice-balance";

type Json = Record<string, unknown>;

// Cap a stored offline-transfer screenshot (base64 data URL) so a single
// action can't bloat the DB. ~1.1MB of base64 ≈ ~800KB image.
const MAX_PROOF_IMAGE_CHARS = 1_100_000;

async function log(userId: string, action: string, entityId?: string, details?: Json) {
  await prisma.activityLog.create({
    data: { userId, action, entityType: "Session", entityId: entityId ?? null, details: details ? JSON.stringify(details) : null },
  }).catch(() => {});
}

function isUniqueViolation(e: unknown, field: string): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError &&
    e.code === "P2002" &&
    String((e.meta as { target?: unknown } | undefined)?.target ?? "").includes(field)
  );
}

// Mirrors the web endSession guard: a manual override must be a finite, non-negative
// integer or it is ignored.
function sanitizeManualMinutes(raw: unknown): number | null {
  if (raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

const sessionInclude = { device: true, tariff: true, pauses: true, orders: true, invoice: true, players: true, reservation: true } as const;

// ── session_start ──
export async function applySessionStart(userId: string, a: Json) {
  const clientRef = a.clientRef as string | undefined;
  // Idempotency depends on a stable clientRef; without one every replay would
  // create a duplicate session, so reject rather than silently dupe.
  if (!clientRef) return { ok: false, error: "missing_clientRef" };

  const existing = await prisma.session.findUnique({ where: { clientRef } });
  if(existing){
    check(existing.createdById===userId&&existing.deviceId===a.deviceId,"شناسه نشست تکراری است",409)
    return {clientRef,ok:true,sessionId:existing.id,dedup:true}
  }

  let tariffId = a.tariffId as string | undefined;
  if (!tariffId) {
    const def = await prisma.tariff.findFirst({ where: { isDefault: true, active: true } });
    if (!def) throw new Error("NO_DEFAULT_TARIFF");
    tariffId = def.id;
  }
  const device = await prisma.device.findUnique({ where: { id: String(a.deviceId) } });
  if (!device) throw new Error("DEVICE_NOT_FOUND");

  const walkIns = Array.isArray(a.walkInNames) ? (a.walkInNames as unknown[]) : [];
  const customerIds = Array.isArray(a.customerIds) ? (a.customerIds as unknown[]) : [];

  // New customers added in the app (name + optional phone). Upsert by phone so a
  // returning customer isn't duplicated; otherwise create a fresh record.
  const newCustomers = Array.isArray(a.newCustomers) ? (a.newCustomers as any[]) : [];
  const createdIds: string[] = [];
  for (const nc of newCustomers) {
    const name = String(nc?.name ?? "").trim();
    if (!name) continue;
    const phone = nc?.phone ? String(nc.phone).trim() : null;
    let cust = phone ? await prisma.customer.findUnique({ where: { phone } }) : null;
    if (!cust) {
      try {
        cust = await prisma.customer.create({ data: { fullName: name, phone: phone || null, tags: "[]" } });
      } catch (e) {
        if (phone && isUniqueViolation(e, "phone")) cust = await prisma.customer.findUnique({ where: { phone } });
        else throw e;
      }
    }
    if (cust) createdIds.push(cust.id);
  }

  const allCustomerIds = [...new Set([...customerIds.map(String), ...createdIds])];

  try {
    const session = await prisma.$transaction(async tx=>{
    const changed=await tx.device.updateMany({where:{id:device.id,active:true,status:{in:["free","reserved"]}},data:{status:"in_use"}})
    check(changed.count,"دستگاه آزاد نیست، ثبت آفلاین نیاز به بررسی دارد",409)
    return tx.session.create({
      data: {
        deviceId: device.id,
        tariffId,
        numberOfPlayers: Math.max(1, Number(a.numberOfPlayers) || allCustomerIds.length + walkIns.length || 1),
        startedAt: a.startedAt ? new Date(String(a.startedAt)) : new Date(),
        status: "active",
        source: "mobile",
        clientRef,
        createdById: userId,
        players: {
          create: [
            ...allCustomerIds.map((cid) => ({ customerId: cid, shareType: "equal" })),
            ...walkIns.map((n) => ({ displayName: String(n), shareType: "equal" })),
          ],
        },
      },
    });
    });
    await log(userId, "session.start.mobile", session.id);
    return { clientRef, ok: true, sessionId: session.id };
  } catch (e) {
    // Concurrent replay of the same action: another insert won the clientRef race.
    if (isUniqueViolation(e, "clientRef")) {
      const dup = await prisma.session.findUnique({ where: { clientRef } });
      if (dup) return { clientRef, ok: true, sessionId: dup.id, dedup: true };
    }
    throw e;
  }
}

// ── session_end (+ optional offline payment) ──
export async function applySessionEnd(userId: string, a: Json) {
  const clientRef = a.clientRef as string | undefined;
  let session = a.sessionClientRef
    ? await prisma.session.findUnique({ where: { clientRef: String(a.sessionClientRef) }, include: sessionInclude })
    : null;
  if (!session && a.sessionId) {
    session = await prisma.session.findUnique({ where: { id: String(a.sessionId) }, include: sessionInclude });
  }
  if (!session) throw new Error("SESSION_NOT_FOUND");

  let invoiceId = session.invoice?.id;
  let invoiceCode = session.invoice?.code;

  check(session.status!=="canceled","نشست لغو شده است")
  if (session.status !== "ended") {
    const sess = session; // narrowed, non-null for the closures below
    // Clamp the client-supplied end time: must be a valid Date within
    // [startedAt, serverNow]; otherwise fall back to server time so a wrong/
    // skewed worker clock can't zero-out or inflate the bill (matches web).
    const serverNow = new Date();
    const parsed = a.endedAt ? new Date(String(a.endedAt)) : null;
    const now =
      parsed &&
      !Number.isNaN(parsed.getTime()) &&
      parsed.getTime() >= sess.startedAt.getTime() &&
      parsed.getTime() <= serverNow.getTime()
        ? parsed
        : serverNow;
    const manual = sanitizeManualMinutes(a.manualBilledMinutes);

    // Compute pricing as if the open pause is closed at `now` (in memory only);
    // the actual pause-close write happens inside the transaction below so the
    // whole end is atomic.
    const pauses = sess.pauses.map((p) => (!p.resumedAt ? { ...p, resumedAt: now } : p));

    const pricing = priceSession({
      startedAt: sess.startedAt,
      status: "active",
      numberOfPlayers: sess.numberOfPlayers,
      manualMinutes: manual,
      pauses,
      deviceCategory: sess.device.category,
      tariff: sess.tariff,
      now,
      discountAmount: Number(a.discountAmount) || 0,
      manualBilledMinutesOverride: manual,
    });
    const menuTotal = sess.orders.reduce((s, o) => s + o.totalPrice, 0);
    const finalAmount = pricing.total + menuTotal;
    if (!Number.isFinite(finalAmount)) throw new Error("INVALID_AMOUNT");
    const depositApplied = reservationDepositApplied(finalAmount, sess.reservation);

    const openPause = sess.pauses.find((p) => !p.resumedAt);

    invoiceId = await withInvoiceCodeRetry(() =>
      prisma.$transaction(async (tx) => {
        if (openPause) {
          await tx.sessionPause.update({ where: { id: openPause.id }, data: { resumedAt: now } });
        }
        await tx.session.update({
          where: { id: sess.id },
          data: {
            status: "ended", endedAt: now, endedById: userId,
            durationMinutes: pricing.durationMinutes, billedMinutes: pricing.billedMinutes,
            manualMinutes: manual, pausedMinutes: pricing.pausedMinutes,
            subtotal: pricing.subtotal, menuTotal, discountAmount: pricing.discount, finalAmount,
            pricingSnapshot: JSON.stringify({ breakdown: pricing.breakdown, billedMinutes: pricing.billedMinutes, offline: true }),
          },
        });
        await tx.device.update({ where: { id: sess.deviceId }, data: { status: "free" } }).catch(() => {});
        const code = await nextInvoiceCode();
        const inv = await tx.invoice.create({
          data: {
            code, sessionId: sess.id, totalAmount: finalAmount, depositApplied,
            status: invoiceStatus({ totalAmount: finalAmount, depositApplied }, 0),
            customerName: null, customerPhone: null,
            itemsJson: JSON.stringify({ breakdown: pricing.breakdown, finalAmount, depositApplied, reservationCode: sess.reservation?.code ?? null, offline: true }),
          },
        });
        if(inv.status==="paid")await recognize(tx,inv.id,userId);
        return inv.id;
      }),
    );
    const inv = await prisma.invoice.findUnique({ where: { id: invoiceId! }, select: { code: true } });
    invoiceCode = inv?.code;
    await log(userId, "session.end.mobile", session.id, { finalAmount });
  }

  if (a.payment && invoiceId) {
    await recordMobilePayment(userId, invoiceId, a.payment as Json, true);
  }
  return { clientRef, ok: true, invoiceId, invoiceCode };
}

// ── standalone offline payment on an existing order ──
export async function applyPayment(userId: string, a: Json) {
  let invoiceId: string | undefined;
  if (a.invoiceCode) {
    const inv = await prisma.invoice.findFirst({ where: { code: String(a.invoiceCode) }, select: { id: true } });
    invoiceId = inv?.id;
  } else if (a.sessionClientRef) {
    const s = await prisma.session.findUnique({ where: { clientRef: String(a.sessionClientRef) }, select: { invoice: { select: { id: true } } } });
    invoiceId = s?.invoice?.id;
  }
  if (!invoiceId) throw new Error("INVOICE_NOT_FOUND");
  await recordMobilePayment(userId, invoiceId, a, true);
  return { clientRef: a.clientRef as string | undefined, ok: true, invoiceId };
}

export async function recordMobilePayment(userId: string, invoiceId: string, p: Json, offline = true):Promise<void> {
  const clientRef = p.clientRef as string | undefined;
  if (clientRef) {
    const dup = await prisma.payment.findUnique({ where: { clientRef } });
    if(dup){check(dup.createdById===userId&&dup.invoiceId===invoiceId&&(p.fullPayment||dup.amount===Number(p.amount))&&dup.method===(p.method||"cash"),"شناسه پرداخت تکراری است",409);return}
  }
  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId } });
  if (!invoice) throw new Error("INVOICE_NOT_FOUND");

  // "Paid in full" (e.g. cash): the worker can't know the server-computed total
  // offline, so they just flag it paid and the server fills in the real remaining.
  const remaining = Math.max(0, invoice.totalAmount - invoice.depositApplied - invoice.paidAmount);
  const amount = p.fullPayment ? remaining : Math.round(Number(p.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    // Already settled (nothing left to pay) → idempotent no-op.
    if (p.fullPayment) return;
    throw new Error("INVALID_AMOUNT");
  }
  if (amount > remaining) throw new Error("INVALID_AMOUNT");

  const method = String(p.method || "cash"); // cash | transfer | card | online | wallet
  const customerId = typeof p.customerId === "string" && p.customerId ? p.customerId : null;

  let proofImage = typeof p.proofImage === "string" ? p.proofImage : null;
  if (proofImage && proofImage.length > MAX_PROOF_IMAGE_CHARS) proofImage = null;

  try {
    await prisma.$transaction(async (tx) => {
      check(["cash","transfer","card","online","wallet"].includes(method),"روش پرداخت معتبر نیست")
      const lock=await tx.invoice.updateMany({where:{id:invoiceId,status:{in:["partial","unpaid"]},paidAmount:invoice.paidAmount},data:{paidAmount:{increment:amount}}})
      check(lock.count,"مانده تغییر کرده است",409)
      if(method==="wallet"){
        check(customerId&&!enabled(),"تأیید مشتری از مسیر تسویه باشگاه لازم است")
        await wallet(tx,userId,customerId,-amount,clientRef||randomUUID(),"پرداخت کیف")
      }
      await tx.payment.create({
        data: {
          sessionId: invoice.sessionId,
          invoiceId: invoice.id,
          customerId,
          amount,
          method,
          reference: p.reference ? String(p.reference) : null,
          status: "completed",
          offline,
          notes: p.comment ? String(p.comment) : null,
          proofImage,
          clientRef: clientRef ?? null,
          paidAt: p.paidAt ? new Date(String(p.paidAt)) : new Date(),
          createdById: userId,
        },
      });
      const agg = await tx.payment.aggregate({ where: { invoiceId: invoice.id, status: "completed" }, _sum: { amount: true } });
      const paid = agg._sum.amount ?? 0;
      const status = invoiceStatus(invoice, paid);
      await tx.invoice.update({ where: { id: invoice.id }, data: { paidAmount: paid, status } });
      if(status==="paid")await recognize(tx,invoice.id,userId);
    });
  } catch (e) {
    // Concurrent replay won the clientRef race — already recorded, treat as success.
    if (isUniqueViolation(e, "clientRef")) return recordMobilePayment(userId,invoiceId,p,offline);
    throw e;
  }
}
