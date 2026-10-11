"use server";

import { prisma } from "@/lib/prisma";
import { requireUser, requireStaff } from "@/lib/auth";
import { revalidatePath } from "next/cache";

export async function createCustomer(input: {
  fullName: string;
  phone?: string;
  tags?: string[];
  notes?: string;
}) {
  await requireUser();
  const customer = await prisma.customer.create({
    data: {
      fullName: input.fullName,
      phone: input.phone || null,
      tags: JSON.stringify(input.tags ?? []),
      notes: input.notes,
    },
  });
  revalidatePath("/customers");
  return customer;
}

export async function updateCustomer(id: string, patch: {
  fullName?: string;
  phone?: string;
  tags?: string[];
  notes?: string;
}) {
  await requireUser();
  // Wallet balance is NEVER writable here — it changes only via adjustWallet (staff-gated).
  const data: Record<string, unknown> = {};
  if (patch.fullName !== undefined) data.fullName = patch.fullName;
  if (patch.phone !== undefined) data.phone = patch.phone || null;
  if (patch.notes !== undefined) data.notes = patch.notes;
  if (patch.tags) data.tags = JSON.stringify(patch.tags);
  await prisma.customer.update({ where: { id }, data });
  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
}

export async function listCustomers(input: {
  q?: string;
  page?: number;
  pageSize?: number;
}) {
  await requireUser();
  const pageSize = Math.min(100, Math.max(5, input.pageSize ?? 20));
  const page = Math.max(1, input.page ?? 1);
  const q = (input.q ?? "").trim();
  const where = q
    ? { OR: [{ fullName: { contains: q } }, { phone: { contains: q } }] }
    : {};
  const [total, items] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: [{ totalSessions: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    items,
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function searchCustomers(query: string) {
  if (!query || query.length < 1) return [];
  const q = query.trim();
  const results = await prisma.customer.findMany({
    where: {
      OR: [
        { fullName: { contains: q } },
        { phone: { contains: q } },
      ],
    },
    take: 10,
    orderBy: { totalSessions: "desc" },
  });
  return results;
}

const MAX_WALLET_ADJUST = 50_000_000; // 50M Toman per single adjustment

export async function adjustWallet(customerId: string, amount: number, note?: string) {
  // Wallet credit/debit is a financial operation — staff only (excludes plain workers).
  const user = await requireStaff();
  if (!Number.isFinite(amount) || Math.abs(amount) > MAX_WALLET_ADJUST) {
    throw new Error("INVALID_AMOUNT");
  }
  await prisma.$transaction([
    prisma.customer.update({
      where: { id: customerId },
      data: { walletBalance: { increment: amount } },
    }),
    prisma.activityLog.create({
      data: {
        userId: user.id,
        action: amount >= 0 ? "wallet.charge" : "wallet.deduct",
        entityType: "Customer",
        entityId: customerId,
        details: JSON.stringify({ amount, note }),
      },
    }),
  ]);
  revalidatePath(`/customers/${customerId}`);
}
