import { prisma } from "@/lib/prisma";
import { DeviceManager } from "@/components/admin/DeviceManager";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function DevicesAdmin() {
  const [devices, platforms, settings] = await Promise.all([
    prisma.device.findMany({
      orderBy: { sortOrder: "asc" },
      include: { _count: { select: { games: true } } },
    }),
    prisma.platform.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, shortName: true, icon: true, color: true, active: true },
    }),
    getSettings(),
  ]);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">مدیریت دستگاه‌ها</h1>
      <DeviceManager
        devices={devices.map(({ _count, ...d }) => ({ ...d, gameCount: _count.games }))}
        platforms={platforms}
        defaultDepositPercent={settings.reservationDepositPercent}
      />
    </div>
  );
}
