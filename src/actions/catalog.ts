"use server";

// Game catalog for online reservation: platforms ("دسته‌بندی سیستم"), games
// and which device has which game installed. Manager only.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireManager } from "@/lib/auth";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const MAX_COVER_BYTES = 300 * 1024;

async function guard(): Promise<{ ok: false; error: string } | null> {
  try {
    await requireManager();
    return null;
  } catch {
    return { ok: false, error: "FORBIDDEN" };
  }
}

function revalidateCatalog() {
  revalidatePath("/admin/games");
  revalidatePath("/admin/devices");
  revalidatePath("/reserve");
}

function firstIssue(e: z.ZodError): string {
  return e.issues[0]?.message ?? "اطلاعات نامعتبر است";
}

// ───── Platforms ─────

const platformSchema = z.object({
  name: z.string().trim().min(1, "نام دسته‌بندی لازم است").max(40, "نام دسته‌بندی طولانی است"),
  shortName: z.string().trim().min(1, "نام کوتاه لازم است").max(12, "نام کوتاه حداکثر ۱۲ حرف است"),
  icon: z.string().trim().max(16, "آیکون معتبر نیست").nullish(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "رنگ معتبر نیست"),
  sortOrder: z.number().int().min(0).max(9999),
  active: z.boolean(),
  tariffId: z.string().min(1).nullish(),
});

export type PlatformInput = z.input<typeof platformSchema>;

async function tariffExists(tariffId: string | null | undefined): Promise<boolean> {
  if (!tariffId) return true;
  return (await prisma.tariff.count({ where: { id: tariffId } })) === 1;
}

export async function createPlatform(input: PlatformInput): Promise<Result<{ id: string }>> {
  const denied = await guard();
  if (denied) return denied;
  const parsed = platformSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const d = parsed.data;
  if (!(await tariffExists(d.tariffId))) return { ok: false, error: "تعرفه انتخاب‌شده وجود ندارد" };
  const row = await prisma.platform.create({
    data: { ...d, icon: d.icon || null, tariffId: d.tariffId || null },
  });
  revalidateCatalog();
  return { ok: true, id: row.id };
}

export async function updatePlatform(id: string, patch: Partial<PlatformInput>): Promise<Result> {
  const denied = await guard();
  if (denied) return denied;
  const parsed = platformSchema.partial().safeParse(patch);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const d = parsed.data;
  if (!(await tariffExists(d.tariffId))) return { ok: false, error: "تعرفه انتخاب‌شده وجود ندارد" };
  const data: Record<string, unknown> = { ...d };
  if ("icon" in d) data.icon = d.icon || null;
  if ("tariffId" in d) data.tariffId = d.tariffId || null;
  const res = await prisma.platform.updateMany({ where: { id }, data });
  if (res.count !== 1) return { ok: false, error: "دسته‌بندی پیدا نشد" };
  revalidateCatalog();
  return { ok: true };
}

// Devices of a deleted platform simply become uncategorized.
export async function deletePlatform(id: string): Promise<Result> {
  const denied = await guard();
  if (denied) return denied;
  await prisma.$transaction([
    prisma.device.updateMany({ where: { platformId: id }, data: { platformId: null } }),
    prisma.platform.deleteMany({ where: { id } }),
  ]);
  revalidateCatalog();
  return { ok: true };
}

// ───── Games ─────

// https URL, or a small inline data:image/(png|jpeg|webp) URL (≤ 300 KB decoded).
function isValidCover(s: string): boolean {
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s.length <= 2048;
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(s);
  if (!m) return false;
  return Math.floor((m[2].length * 3) / 4) <= MAX_COVER_BYTES;
}

const gameSchema = z.object({
  title: z.string().trim().min(1, "نام بازی لازم است").max(80, "نام بازی طولانی است"),
  genre: z.string().trim().max(40, "ژانر طولانی است").nullish(),
  description: z.string().trim().max(1000, "توضیحات طولانی است").nullish(),
  coverImage: z
    .string()
    .trim()
    .max(Math.ceil((MAX_COVER_BYTES * 4) / 3) + 64, "حجم تصویر کاور حداکثر ۳۰۰ کیلوبایت است")
    .refine((s) => s === "" || isValidCover(s), "تصویر کاور باید آدرس https یا تصویر PNG/JPEG/WEBP تا ۳۰۰ کیلوبایت باشد")
    .nullish(),
  maxPlayers: z.number().int().min(1, "حداکثر بازیکن معتبر نیست").max(12, "حداکثر بازیکن معتبر نیست").nullish(),
  sortOrder: z.number().int().min(0).max(9999),
  active: z.boolean(),
});

export type GameInput = z.input<typeof gameSchema>;

function gameData(d: Partial<z.output<typeof gameSchema>>): Record<string, unknown> {
  const data: Record<string, unknown> = { ...d };
  for (const k of ["genre", "description", "coverImage"] as const) {
    if (k in d) data[k] = d[k] || null;
  }
  if ("maxPlayers" in d) data.maxPlayers = d.maxPlayers ?? null;
  return data;
}

export async function createGame(input: GameInput): Promise<Result<{ id: string }>> {
  const denied = await guard();
  if (denied) return denied;
  const parsed = gameSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const row = await prisma.game.create({ data: { title: parsed.data.title, ...gameData(parsed.data) } });
  revalidateCatalog();
  return { ok: true, id: row.id };
}

export async function updateGame(id: string, patch: Partial<GameInput>): Promise<Result> {
  const denied = await guard();
  if (denied) return denied;
  const parsed = gameSchema.partial().safeParse(patch);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const res = await prisma.game.updateMany({ where: { id }, data: gameData(parsed.data) });
  if (res.count !== 1) return { ok: false, error: "بازی پیدا نشد" };
  revalidateCatalog();
  return { ok: true };
}

// Games with reservation history are deactivated instead of deleted.
export async function deleteGame(id: string): Promise<Result<{ deactivated: boolean }>> {
  const denied = await guard();
  if (denied) return denied;
  const used = await prisma.reservation.count({ where: { gameId: id } });
  if (used > 0) {
    await prisma.game.updateMany({ where: { id }, data: { active: false } });
  } else {
    await prisma.game.deleteMany({ where: { id } });
  }
  revalidateCatalog();
  return { ok: true, deactivated: used > 0 };
}

// ───── Device ↔ game links ─────

const idList = z.array(z.string().min(1)).max(500);

export async function setGameDevices(gameId: string, deviceIds: string[]): Promise<Result> {
  const denied = await guard();
  if (denied) return denied;
  const parsed = idList.safeParse(deviceIds);
  if (!parsed.success) return { ok: false, error: "فهرست دستگاه‌ها معتبر نیست" };
  if ((await prisma.game.count({ where: { id: gameId } })) !== 1) return { ok: false, error: "بازی پیدا نشد" };
  const devices = await prisma.device.findMany({ where: { id: { in: parsed.data } }, select: { id: true } });
  await prisma.$transaction([
    prisma.deviceGame.deleteMany({ where: { gameId } }),
    prisma.deviceGame.createMany({ data: devices.map((d) => ({ deviceId: d.id, gameId })) }),
  ]);
  revalidateCatalog();
  return { ok: true };
}

export async function setDeviceGames(deviceId: string, gameIds: string[]): Promise<Result> {
  const denied = await guard();
  if (denied) return denied;
  const parsed = idList.safeParse(gameIds);
  if (!parsed.success) return { ok: false, error: "فهرست بازی‌ها معتبر نیست" };
  if ((await prisma.device.count({ where: { id: deviceId } })) !== 1) return { ok: false, error: "دستگاه پیدا نشد" };
  const games = await prisma.game.findMany({ where: { id: { in: parsed.data } }, select: { id: true } });
  await prisma.$transaction([
    prisma.deviceGame.deleteMany({ where: { deviceId } }),
    prisma.deviceGame.createMany({ data: games.map((g) => ({ deviceId, gameId: g.id })) }),
  ]);
  revalidateCatalog();
  return { ok: true };
}
