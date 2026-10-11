import { prisma } from "@/lib/prisma";
import { GameCatalogManager } from "@/components/admin/GameCatalogManager";

export const dynamic = "force-dynamic";

export default async function GamesAdmin() {
  const [platforms, games, devices, tariffs] = await Promise.all([
    prisma.platform.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { devices: true } } },
    }),
    prisma.game.findMany({
      orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
      include: { devices: { select: { deviceId: true } } },
    }),
    prisma.device.findMany({
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, label: true, color: true, platformId: true, active: true },
    }),
    prisma.tariff.findMany({
      where: { active: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { id: true, name: true },
    }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">بازی‌ها و پلتفرم‌ها</h1>
        <p className="text-fg-muted text-sm mt-1">
          دسته‌بندی سیستم‌ها (مثل PS5، PS4، PC) و بازی‌های نصب‌شده روی هر دستگاه را برای رزرو آنلاین تعریف کنید.
          دستگاه‌ها را از صفحه‌ی «دستگاه‌ها» به دسته‌بندی وصل کنید.
        </p>
      </div>
      <GameCatalogManager
        platforms={platforms.map(({ _count, ...p }) => ({ ...p, deviceCount: _count.devices }))}
        games={games.map(({ devices: links, ...g }) => ({ ...g, deviceIds: links.map((l) => l.deviceId) }))}
        devices={devices}
        tariffs={tariffs}
      />
    </div>
  );
}
