"use server";

import {cancelCombo} from "@/lib/v2/hall"
import {enabled} from "@/lib/v2/core"
import {recognize} from "@/lib/v2/club"
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { calculatePrice, type TimeRule } from "@/lib/pricing";
import { nextInvoiceCode, withInvoiceCodeRetry } from "@/lib/invoice-code";
import { invoiceStatus, reservationDepositApplied } from "@/lib/invoice-balance";

interface StartSessionInput {
  deviceId: string;
  reservationId?: string;
  tariffId?: string;
  numberOfPlayers: number;
  customerIds: string[];
  walkInNames: string[];
  notes?: string;
}

export async function startSession(input: StartSessionInput) {
  const user = await requireUser();

  if (input.reservationId) {
    const reservation = await prisma.reservation.findUnique({ where: { id: input.reservationId } });
    if (!reservation || reservation.status !== "started" || reservation.deviceId !== input.deviceId || !reservation.checkedInAt) {
      throw new Error("INVALID_RESERVATION_SESSION");
    }
  }

  // Validate device is free
  const device = await prisma.device.findUnique({ where: { id: input.deviceId } });
  if (!device) throw new Error("DEVICE_NOT_FOUND");
  if (device.status !== "free" && device.status !== "reserved") {
    throw new Error("DEVICE_NOT_AVAILABLE");
  }
  if (!device.active) throw new Error("DEVICE_INACTIVE");

  // Pick tariff
  let tariffId = input.tariffId;
  if (!tariffId) {
    const def = await prisma.tariff.findFirst({
      where: { isDefault: true, active: true },
      orderBy: { createdAt: "asc" },
    });
    if (!def) throw new Error("NO_DEFAULT_TARIFF");
    tariffId = def.id;
  }

  const session = await prisma.$transaction(async tx=>{
    const claimed=await tx.device.updateMany({where:{id:input.deviceId,active:true,status:{in:["free","reserved"]}},data:{status:"in_use"}})
    if(!claimed.count)throw new Error("DEVICE_NOT_AVAILABLE")
    return tx.session.create({
    data: {
      reservationId: input.reservationId,
      deviceId: input.deviceId,
      tariffId,
      numberOfPlayers: Math.max(1, input.numberOfPlayers || 1),
      notes: input.notes,
      status: "active",
      createdById: user.id,
      players: {
        create: [
          ...input.customerIds.map((cid) => ({
            customerId: cid,
            shareType: "equal",
          })),
          ...input.walkInNames.map((name) => ({
            displayName: name,
            shareType: "equal",
          })),
        ],
      },
    },
  });

  });

  await prisma.activityLog.create({
    data: {
      userId: user.id,
      action: "session.start",
      entityType: "Session",
      entityId: session.id,
      details: JSON.stringify({ deviceId: input.deviceId, players: input.numberOfPlayers }),
    },
  });

  revalidatePath("/panel");
  revalidatePath("/worker");
  return { id: session.id };
}

export async function pauseSession(id: string, reason?: string) {
  const user = await requireUser();
  const session = await prisma.session.findUnique({ where: { id }, include: { pauses: true } });
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status !== "active") throw new Error("CANNOT_PAUSE");

  await prisma.$transaction([
    prisma.sessionPause.create({
      data: { sessionId: id, reason, pausedAt: new Date() },
    }),
    prisma.session.update({
      where: { id },
      data: { status: "paused" },
    }),
    prisma.activityLog.create({
      data: {
        userId: user.id,
        action: "session.pause",
        entityType: "Session",
        entityId: id,
      },
    }),
  ]);
  revalidatePath("/panel");
  revalidatePath("/worker");
  revalidatePath(`/sessions/${id}`);
}

export async function resumeSession(id: string) {
  const user = await requireUser();
  const session = await prisma.session.findUnique({
    where: { id },
    include: { pauses: { where: { resumedAt: null }, orderBy: { pausedAt: "desc" }, take: 1 } },
  });
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status !== "paused") throw new Error("CANNOT_RESUME");

  const openPause = session.pauses[0];
  if (openPause) {
    await prisma.sessionPause.update({
      where: { id: openPause.id },
      data: { resumedAt: new Date() },
    });
  }
  await prisma.session.update({
    where: { id },
    data: { status: "active" },
  });
  await prisma.activityLog.create({
    data: {
      userId: user.id,
      action: "session.resume",
      entityType: "Session",
      entityId: id,
    },
  });
  revalidatePath("/panel");
  revalidatePath("/worker");
  revalidatePath(`/sessions/${id}`);
}

export async function endSession(input: {
  id: string;
  discountAmount?: number;
  notes?: string;
  // Worker/operator manual override of billed minutes (e.g. force 65 → 75 or correct it)
  manualBilledMinutes?: number | null;
}) {
  const user = await requireUser();
  const session = await prisma.session.findUnique({
    where: { id: input.id },
    include: {
      device: true,
      tariff: true,
      pauses: true,
      orders: true,
      reservation: true,
    },
  });
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status === "ended") throw new Error("ALREADY_ENDED");

  const now = new Date();
  // If currently paused, close any open pause
  if (session.status === "paused") {
    const open = session.pauses.find((p) => !p.resumedAt);
    if (open) {
      await prisma.sessionPause.update({
        where: { id: open.id },
        data: { resumedAt: now },
      });
    }
  }

  // Total paused minutes + concrete pause windows (for the time-of-day multiplier)
  const allPauses = await prisma.sessionPause.findMany({ where: { sessionId: input.id } });
  const pauseIntervals = allPauses
    .map((p) => ({ start: p.pausedAt, end: p.resumedAt ?? now }))
    .filter((w) => w.end.getTime() > w.start.getTime());
  const pausedMs = pauseIntervals.reduce(
    (acc, w) => acc + (w.end.getTime() - w.start.getTime()),
    0,
  );
  const pausedMinutes = Math.floor(pausedMs / 60000);

  const tariff = session.tariff;
  let timeRules: TimeRule[] = [];
  let categoryRates: Record<string, number> = {};
  let perPersonRates: number[] = [];
  try { timeRules = JSON.parse(tariff.timeRules || "[]"); } catch {}
  try { categoryRates = JSON.parse(tariff.categoryRates || "{}"); } catch {}
  try { perPersonRates = JSON.parse(tariff.perPersonRates || "[]"); } catch {}

  const manualBilledMinutes =
    input.manualBilledMinutes != null && input.manualBilledMinutes >= 0
      ? Math.round(input.manualBilledMinutes)
      : null;

  const pricing = calculatePrice({
    startedAt: session.startedAt,
    endedAt: now,
    pausedMinutes,
    numberOfPlayers: session.numberOfPlayers,
    deviceCategory: session.device.category,
    hourlyRate: tariff.hourlyRate,
    minimumCharge: tariff.minimumCharge,
    billingUnit: tariff.billingUnit,
    roundingRule: tariff.roundingRule as "up" | "down" | "nearest",
    extraPersonRate: tariff.extraPersonRate,
    pricingMode: tariff.pricingMode as "flat" | "tiered",
    perPersonRates,
    manualBilledMinutes,
    timeRules,
    pauseIntervals,
    categoryRates,
    discountAmount: input.discountAmount ?? 0,
  });

  const menuTotal = session.orders.reduce((acc, o) => acc + o.totalPrice, 0);
  const finalAmount = pricing.total + menuTotal;
  const depositApplied = reservationDepositApplied(finalAmount, session.reservation);

  const invoiceId = await withInvoiceCodeRetry(() => prisma.$transaction(async (tx) => {
    const updated = await tx.session.update({
      where: { id: input.id },
      data: {
        status: "ended",
        endedAt: now,
        endedById: user.id,
        durationMinutes: pricing.durationMinutes,
        billedMinutes: pricing.billedMinutes,
        manualMinutes: manualBilledMinutes,
        pausedMinutes,
        subtotal: pricing.subtotal,
        menuTotal,
        discountAmount: pricing.discount,
        finalAmount,
        notes: input.notes ?? session.notes,
        pricingSnapshot: JSON.stringify({
          breakdown: pricing.breakdown,
          billedMinutes: pricing.billedMinutes,
          autoBilledMinutes: pricing.autoBilledMinutes,
          isManualMinutes: pricing.isManualMinutes,
          appliedRules: pricing.appliedRules,
          tariff: {
            name: tariff.name,
            hourlyRate: tariff.hourlyRate,
            billingUnit: tariff.billingUnit,
          },
        }),
      },
    });

    await tx.device.update({
      where: { id: session.deviceId },
      data: { status: "free" },
    });

    // Auto-create invoice
    const code = await nextInvoiceCode();
    const playerNames = await tx.sessionPlayer.findMany({
      where: { sessionId: updated.id },
      include: { customer: { select: { fullName: true, phone: true } } },
    });
    const customer = playerNames.find((p) => p.customer)?.customer;

    const invoice = await tx.invoice.create({
      data: {
        code,
        sessionId: updated.id,
        totalAmount: finalAmount,
        depositApplied,
        status: invoiceStatus({ totalAmount: finalAmount, depositApplied }, 0),
        customerName: customer?.fullName ?? null,
        customerPhone: customer?.phone ?? null,
        itemsJson: JSON.stringify({
          breakdown: pricing.breakdown,
          menu: session.orders,
          finalAmount,
          reservationCode: session.reservation?.code ?? null,
          depositApplied,
        }),
      },
    });

    if(invoice.status==="paid")await recognize(tx,invoice.id,user.id)
    // Bump customer stats
    const customerIds = playerNames
      .map((p) => p.customerId)
      .filter((x): x is string => Boolean(x));
    if (customerIds.length > 0) {
      const sharePerCustomer = finalAmount / customerIds.length;
      for (const cid of customerIds) {
        await tx.customer.update({
          where: { id: cid },
          data: {
            totalSessions: { increment: 1 },
            totalSpent: { increment: sharePerCustomer },
          },
        });
      }
    }

    await tx.activityLog.create({
      data: {
        userId: user.id,
        action: "session.end",
        entityType: "Session",
        entityId: input.id,
        details: JSON.stringify({ finalAmount, durationMinutes: pricing.durationMinutes }),
      },
    });

    return invoice.id;
  }));

  revalidatePath("/panel");
  revalidatePath("/worker");
  revalidatePath(`/sessions/${input.id}`);
  return { finalAmount, invoiceId };
}

export async function cancelSession(id: string) {
  const user = await requireUser();
  const session = await prisma.session.findUnique({ where: { id } });
  if (!session) throw new Error("SESSION_NOT_FOUND");
  if (session.status === "ended") throw new Error("ALREADY_ENDED");

  await prisma.$transaction([
    prisma.session.update({
      where: { id },
      data: { status: "canceled", endedAt: new Date(), endedById: user.id },
    }),
    prisma.device.update({
      where: { id: session.deviceId },
      data: { status: "free" },
    }),
    prisma.activityLog.create({
      data: { userId: user.id, action: "session.cancel", entityType: "Session", entityId: id },
    }),
  ]);
  revalidatePath("/panel");
  revalidatePath("/worker");
}

export async function setSessionPlayers(sessionId: string, count: number) {
  await requireUser();
  await prisma.session.update({
    where: { id: sessionId },
    data: { numberOfPlayers: Math.max(1, count) },
  });
  revalidatePath(`/sessions/${sessionId}`);
}

export async function addMenuOrder(input: {
  sessionId: string;
  menuItemId: string;
  quantity: number;
}) {
  await requireUser();
  if(!Number.isSafeInteger(input.quantity)||input.quantity<=0)throw new Error("تعداد نامعتبر")
  await prisma.$transaction(async tx=>{
    const item=await tx.menuItem.findFirstOrThrow({where:{id:input.menuItemId,active:true}})
    await tx.session.findFirstOrThrow({where:{id:input.sessionId,status:{in:["active","paused"]}}})
    if(item.stock!==null){
      const changed=await tx.menuItem.updateMany({where:{id:item.id,stock:{gte:input.quantity}},data:{stock:{decrement:input.quantity}}})
      if(!changed.count)throw new Error("موجودی کافی نیست")
    }
    await tx.menuOrder.create({data:{sessionId:input.sessionId,menuItemId:item.id,quantity:input.quantity,unitPrice:item.price,totalPrice:item.price*input.quantity}})
  })
  revalidatePath(`/sessions/${input.sessionId}`);
}

export async function removeMenuOrder(orderId: string) {
  const user=await requireUser();
  const order = await prisma.menuOrder.findUnique({
    where: { id: orderId },
    include: { menuItem: true },
  });
  if (!order) return;
  await prisma.$transaction(async tx=>{
    await tx.session.findFirstOrThrow({where:{id:order.sessionId,status:{in:["active","paused"]}}})
    if(enabled() && await cancelCombo(tx,order,user.id))return;
    await tx.menuOrder.delete({where:{id:orderId}})
    if(order.menuItem.stock!=null)await tx.menuItem.update({where:{id:order.menuItemId},data:{stock:{increment:order.quantity}}})
  })
  revalidatePath(`/sessions/${order.sessionId}`);
}
