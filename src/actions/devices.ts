"use server";

import { prisma } from "@/lib/prisma";
import { requireUser, requireManager } from "@/lib/auth";
import { revalidatePath } from "next/cache";

// Online-reservation fields shared by create/update.
export interface DeviceReservationFields {
  platformId?: string | null;
  maxPlayers?: number;
  reservable?: boolean;
  depositPercent?: number | null; // null → settings.reservationDepositPercent
}

type DeviceResult = { ok: true } | { ok: false; error: string };

// Validates the reservation fields; returns the Prisma data or a Persian error.
async function reservationData(
  input: DeviceReservationFields,
): Promise<{ ok: true; data: DeviceReservationFields } | { ok: false; error: string }> {
  const data: DeviceReservationFields = {};
  if (input.platformId !== undefined) {
    if (input.platformId && (await prisma.platform.count({ where: { id: input.platformId } })) !== 1) {
      return { ok: false, error: "دسته‌بندی انتخاب‌شده وجود ندارد" };
    }
    data.platformId = input.platformId || null;
  }
  if (input.maxPlayers !== undefined) {
    if (!Number.isInteger(input.maxPlayers) || input.maxPlayers < 1 || input.maxPlayers > 12) {
      return { ok: false, error: "حداکثر تعداد بازیکن باید بین ۱ تا ۱۲ باشد" };
    }
    data.maxPlayers = input.maxPlayers;
  }
  if (input.reservable !== undefined) data.reservable = input.reservable === true;
  if (input.depositPercent !== undefined) {
    const p = input.depositPercent;
    if (p !== null && (!Number.isFinite(p) || p < 0 || p > 100)) {
      return { ok: false, error: "درصد بیعانه باید بین ۰ تا ۱۰۰ باشد" };
    }
    data.depositPercent = p;
  }
  return { ok: true, data };
}

export async function createDevice(input: {
  name: string;
  label: string;
  category?: string;
  color?: string;
} & DeviceReservationFields): Promise<DeviceResult> {
  await requireManager();
  const extra = await reservationData(input);
  if (!extra.ok) return extra;
  const lastSort = await prisma.device.aggregate({ _max: { sortOrder: true } });
  await prisma.device.create({
    data: {
      name: input.name,
      label: input.label,
      category: input.category ?? "normal",
      color: input.color ?? "#3b82f6",
      sortOrder: (lastSort._max.sortOrder ?? 0) + 1,
      ...extra.data,
    },
  });
  revalidatePath("/panel");
  revalidatePath("/worker");
  revalidatePath("/admin/devices");
  revalidatePath("/reserve");
  return { ok: true };
}

export async function updateDevice(id: string, patch: {
  name?: string;
  label?: string;
  category?: string;
  color?: string;
  active?: boolean;
} & DeviceReservationFields): Promise<DeviceResult> {
  await requireManager();
  const extra = await reservationData(patch);
  if (!extra.ok) return extra;
  const { name, label, category, color, active } = patch;
  await prisma.device.update({ where: { id }, data: { name, label, category, color, active, ...extra.data } });
  revalidatePath("/panel");
  revalidatePath("/worker");
  revalidatePath("/admin/devices");
  revalidatePath("/reserve");
  return { ok: true };
}

export async function setDeviceStatus(id: string, status: string) {
  await requireUser();
  // Don't override in_use unless explicitly requested by the operator (e.g., to mark out_of_service)
  await prisma.device.update({ where: { id }, data: { status } });
  revalidatePath("/panel");
  revalidatePath("/worker");
}

export async function deleteDevice(id: string) {
  await requireManager();
  // Soft-disable instead of hard delete (preserve history)
  await prisma.device.update({ where: { id }, data: { active: false, status: "out_of_service" } });
  revalidatePath("/panel");
  revalidatePath("/worker");
  revalidatePath("/admin/devices");
}
