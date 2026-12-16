"use server";

import {enabled,num,post} from "@/lib/v2/core"
import { prisma } from "@/lib/prisma";
import { requireManager, hashPassword } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { updateSettings as saveSettings, type ShopSettings, getSettings } from "@/lib/settings";
import { sendSms, type KavenegarSendResult } from "@/lib/kavenegar";
import { normalizeCardNumber } from "@/lib/cards";

// ───── Tariffs ─────

export async function createTariff(input: {
  name: string;
  hourlyRate: number;
  minimumCharge?: number;
  billingUnit?: number;
  roundingRule?: string;
  extraPersonRate?: number;
  pricingMode?: string;
  perPersonRates?: number[];
  timeRules?: unknown[];
  categoryRates?: Record<string, number>;
  isDefault?: boolean;
}) {
  await requireManager();
  if (input.isDefault) {
    await prisma.tariff.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
  }
  await prisma.tariff.create({
    data: {
      name: input.name,
      hourlyRate: input.hourlyRate,
      minimumCharge: input.minimumCharge ?? 0,
      billingUnit: input.billingUnit ?? 15,
      roundingRule: input.roundingRule ?? "up",
      extraPersonRate: input.extraPersonRate ?? 0,
      pricingMode: input.pricingMode ?? "flat",
      perPersonRates: JSON.stringify(input.perPersonRates ?? []),
      timeRules: JSON.stringify(input.timeRules ?? []),
      categoryRates: JSON.stringify(input.categoryRates ?? {}),
      isDefault: input.isDefault ?? false,
    },
  });
  revalidatePath("/admin/tariffs");
}

export async function updateTariff(id: string, patch: {
  name?: string;
  hourlyRate?: number;
  minimumCharge?: number;
  billingUnit?: number;
  roundingRule?: string;
  extraPersonRate?: number;
  pricingMode?: string;
  perPersonRates?: number[];
  timeRules?: unknown[];
  categoryRates?: Record<string, number>;
  isDefault?: boolean;
  active?: boolean;
}) {
  await requireManager();
  if (patch.isDefault) {
    await prisma.tariff.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
  }
  const data: Record<string, unknown> = { ...patch };
  if (patch.timeRules) data.timeRules = JSON.stringify(patch.timeRules);
  if (patch.categoryRates) data.categoryRates = JSON.stringify(patch.categoryRates);
  if (patch.perPersonRates) data.perPersonRates = JSON.stringify(patch.perPersonRates);
  await prisma.tariff.update({ where: { id }, data });
  revalidatePath("/admin/tariffs");
}

export async function deleteTariff(id: string) {
  await requireManager();
  await prisma.tariff.update({ where: { id }, data: { active: false } });
  revalidatePath("/admin/tariffs");
}

// ───── Menu items ─────

export async function createMenuItem(input: {
  name: string;
  category: string;
  price: number;
  stock?: number;
}) {
  await requireManager();
  await prisma.menuItem.create({
    data: {
      name: input.name,
      category: input.category,
      price: input.price,
      stock: input.stock ?? null,
    },
  });
  revalidatePath("/admin/menu");
}

export async function updateMenuItem(id: string, patch: {
  name?: string;
  category?: string;
  price?: number;
  stock?: number | null;
  active?: boolean;
}) {
  await requireManager();
  await prisma.menuItem.update({ where: { id }, data: patch });
  revalidatePath("/admin/menu");
}

// ───── Users ─────

export async function createUser(input: {
  fullName: string;
  username: string;
  password: string;
  role: "operator" | "manager" | "worker";
}) {
  await requireManager();
  const username = input.username.trim().toLowerCase();
  const all = await prisma.user.findMany({ select: { username: true } });
  if (all.some((u) => u.username.toLowerCase() === username)) {
    throw new Error("USERNAME_TAKEN");
  }
  await prisma.user.create({
    data: {
      fullName: input.fullName,
      username,
      passwordHash: hashPassword(input.password),
      role: input.role,
    },
  });
  revalidatePath("/admin/users");
}

// Guard: never leave the shop without an active manager.
async function ensureNotLastManager(excludeId: string) {
  const others = await prisma.user.count({
    where: { role: "manager", active: true, id: { not: excludeId } },
  });
  if (others === 0) throw new Error("LAST_MANAGER");
}

export async function setUserActive(id: string, active: boolean) {
  await requireManager();
  if (!active) {
    const target = await prisma.user.findUnique({ where: { id } });
    if (target?.role === "manager") await ensureNotLastManager(id);
  }
  await prisma.user.update({ where: { id }, data: { active, mobileTokens:{deleteMany:{}} } });
  revalidatePath("/admin/users");
}

export async function changePassword(id: string, newPassword: string) {
  await requireManager();
  if (!newPassword || newPassword.length < 4) throw new Error("PASSWORD_TOO_SHORT");
  await prisma.user.update({
    where: { id },
    data: { passwordHash: hashPassword(newPassword), mobileTokens:{deleteMany:{}} },
  });
  revalidatePath("/admin/users");
}

export async function updateUser(id: string, patch: {
  fullName?: string;
  role?: "operator" | "manager" | "worker";
}) {
  await requireManager();
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw new Error("USER_NOT_FOUND");
  // Demoting the last active manager would lock admin out.
  if (patch.role && patch.role !== "manager" && target.role === "manager" && target.active) {
    await ensureNotLastManager(id);
  }
  const data: Record<string, unknown> = {};
  if (patch.fullName !== undefined && patch.fullName.trim()) data.fullName = patch.fullName.trim();
  if (patch.role !== undefined) { data.role = patch.role; data.mobileTokens={deleteMany:{}} }
  await prisma.user.update({ where: { id }, data });
  revalidatePath("/admin/users");
}

export async function deleteUser(id: string) {
  const me = await requireManager();
  if (me.id === id) throw new Error("CANNOT_DELETE_SELF");
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) throw new Error("USER_NOT_FOUND");
  if (target.role === "manager") await ensureNotLastManager(id);
  try {
    await prisma.user.delete({ where: { id } });
  } catch {
    // The user has activity history (sessions/payments/expenses) → FK constraint.
    throw new Error("USER_HAS_HISTORY");
  }
  revalidatePath("/admin/users");
}

// ───── Settings ─────

// Numeric reservation settings → [min, max] (integers unless listed in FLOAT_KEYS).
const RESERVATION_RANGES: Partial<Record<keyof ShopSettings, [number, number]>> = {
  reservationDepositPercent: [0, 100],
  reservationDaysAhead: [1, 30],
  reservationMinLeadMinutes: [0, 24 * 60],
  reservationMaxHours: [1, 12],
  reservationHoldMinutes: [5, 60],
  reservationCancelDeadlineHours: [0, 24 * 30],
  reservationCancelPenaltyPercent: [0, 100],
  reservationNoShowGraceMinutes: [0, 24 * 60],
};
const FLOAT_KEYS = new Set<string>(["reservationCancelDeadlineHours"]);

// Clamps/validates the reservation fields server-side; never trust the form.
function sanitizeReservationSettings(patch: Partial<ShopSettings>): Partial<ShopSettings> {
  const out = { ...patch } as Record<string, unknown>;
  for (const [key, [min, max]] of Object.entries(RESERVATION_RANGES) as [string, [number, number]][]) {
    if (!(key in out)) continue;
    const n = Number(out[key]);
    if (!Number.isFinite(n)) {
      delete out[key];
      continue;
    }
    const v = Math.min(max, Math.max(min, n));
    out[key] = FLOAT_KEYS.has(key) ? v : Math.round(v);
  }
  for (const key of ["reservationOpenTime", "reservationCloseTime"]) {
    if (key in out && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(out[key]))) delete out[key];
  }
  if ("reservationEnabled" in out) out.reservationEnabled = out.reservationEnabled === true;
  // Only the test gateway exists for reservations right now.
  if ("reservationPaymentProvider" in out) out.reservationPaymentProvider = "mock";
  if ("reservationInstructions" in out) out.reservationInstructions = String(out.reservationInstructions ?? "").slice(0, 2000);
  if ("kavenegarOtpTemplate" in out) out.kavenegarOtpTemplate = String(out.kavenegarOtpTemplate ?? "").trim().slice(0, 100);
  return out as Partial<ShopSettings>;
}

export async function updateSettings(patch: Partial<ShopSettings>) {
  await requireManager();
  await saveSettings(sanitizeReservationSettings(patch));
  revalidatePath("/admin/settings");
  revalidatePath("/", "layout");
}

// ───── Expenses ─────

export async function createExpense(input: {
  category: string;
  title: string;
  amount: number;
  description?: string;
  paidAt?: Date;
}) {
  const user = await requireManager();
  await prisma.$transaction(async tx=>{
  const row=await tx.expense.create({
    data: {
      category: input.category,
      title: input.title,
      amount: input.amount,
      description: input.description,
      paidAt: input.paidAt ?? new Date(),
      createdById: user.id,
    },
  });
  if(enabled())await post(tx,user.id,row.id,"manual",row.title,{["expense:"+(row.category==="salary"?"payroll":row.category)]:num(row.amount,1),bank:-row.amount},row.paidAt)
  })
  revalidatePath("/expenses");
}

export async function deleteExpense(id: string) {
  await requireManager();
  if(enabled())throw new Error("اصلاح با سند برگشتی انجام شود")
  await prisma.expense.delete({ where: { id } });
  revalidatePath("/expenses");
}

// ───── Bank cards (کارت‌به‌کارت) ─────

export async function createCard(input: { cardNumber: string; holderName: string; bank?: string }) {
  await requireManager();
  const cardNumber = normalizeCardNumber(input.cardNumber);
  if (cardNumber.length !== 16) throw new Error("INVALID_CARD");
  if (!input.holderName.trim()) throw new Error("MISSING_HOLDER");
  const last = await prisma.bankCard.aggregate({ _max: { sortOrder: true } });
  await prisma.bankCard.create({
    data: {
      cardNumber,
      holderName: input.holderName.trim(),
      bank: input.bank?.trim() || null,
      sortOrder: (last._max.sortOrder ?? 0) + 1,
    },
  });
  revalidatePath("/admin/cards");
}

export async function updateCard(id: string, patch: {
  cardNumber?: string;
  holderName?: string;
  bank?: string;
  active?: boolean;
}) {
  await requireManager();
  const data: Record<string, unknown> = {};
  if (patch.cardNumber !== undefined) {
    const cn = normalizeCardNumber(patch.cardNumber);
    if (cn.length !== 16) throw new Error("INVALID_CARD");
    data.cardNumber = cn;
  }
  if (patch.holderName !== undefined) {
    if (!patch.holderName.trim()) throw new Error("MISSING_HOLDER");
    data.holderName = patch.holderName.trim();
  }
  if (patch.bank !== undefined) data.bank = patch.bank.trim() || null;
  if (patch.active !== undefined) data.active = patch.active;
  await prisma.bankCard.update({ where: { id }, data });
  revalidatePath("/admin/cards");
}

export async function deleteCard(id: string) {
  await requireManager();
  await prisma.bankCard.delete({ where: { id } });
  revalidatePath("/admin/cards");
}

// ───── SMS test ─────

export async function sendTestSms(phone: string): Promise<KavenegarSendResult> {
  await requireManager();
  const settings = await getSettings();
  return sendSms({
    receptor: phone,
    message: `پیامک تست از سیستم ${settings.shopName}.\nاگر این پیام را دریافت کردید، تنظیمات کاوه‌نگار درست است.`,
  });
}
