import { prisma } from "@/lib/prisma";
import { DeviceCard } from "@/components/DeviceCard";
import { priceSession } from "@/lib/session-pricing";
import { formatToman } from "@/lib/format";
import { startOfDay, endOfDay } from "@/lib/jalali";
import { upcomingReservationChips } from "@/components/staff/upcoming";
import Link from "next/link";

export const dynamic = "force-dynamic";

async function getData() {
  const [devices, tariffs, recentCustomers, todayStart, upcoming] = await Promise.all([
    prisma.device.findMany({
      where: { active: true },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.tariff.findMany({
      where: { active: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    }),
    prisma.customer.findMany({
      orderBy: { totalSessions: "desc" },
      take: 8,
      select: { id: true, fullName: true, phone: true },
    }),
    Promise.resolve(startOfDay()),
    upcomingReservationChips(),
  ]);

  const activeSessions = await prisma.session.findMany({
    where: { status: { in: ["active", "paused"] } },
    include: {
      tariff: true,
      device: true,
      pauses: true,
      players: { include: { customer: true } },
    },
  });

  // Today's stats
  const todayInvoices = await prisma.invoice.findMany({
    where: { createdAt: { gte: todayStart, lt: endOfDay() } },
    select: { totalAmount: true, paidAmount: true },
  });
  const todaySessions = await prisma.session.count({
    where: { startedAt: { gte: todayStart }, status: { in: ["ended"] } },
  });
  const todayRevenue = todayInvoices.reduce((acc, i) => acc + i.totalAmount, 0);
  const todayPaid = todayInvoices.reduce((acc, i) => acc + i.paidAmount, 0);

  // Compute estimated cost per active session
  const now = new Date();
  const enriched = devices.map((dev) => {
    const session = activeSessions.find((s) => s.deviceId === dev.id);
    if (!session) return { device: dev, session: null };

    const pricing = priceSession({
      startedAt: session.startedAt,
      status: session.status,
      numberOfPlayers: session.numberOfPlayers,
      manualMinutes: session.manualMinutes,
      pauses: session.pauses,
      deviceCategory: dev.category,
      tariff: session.tariff,
      now,
    });

    const playerNames = session.players
      .map((p) => p.customer?.fullName ?? p.displayName)
      .filter((x): x is string => Boolean(x));

    const openPause = session.pauses.find((p) => !p.resumedAt);

    return {
      device: dev,
      session: {
        id: session.id,
        startedAt: session.startedAt,
        numberOfPlayers: session.numberOfPlayers,
        pausedMinutes: pricing.pausedMinutes,
        status: session.status,
        pausedAt: openPause?.pausedAt ?? null,
        estimatedCost: pricing.total,
        playerNames,
      },
    };
  });

  return {
    devices: enriched,
    tariffs,
    recentCustomers,
    todayRevenue,
    todayPaid,
    todaySessions,
    activeSessions: activeSessions.length,
    upcoming,
  };
}

export default async function DashboardPage() {
  const data = await getData();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">داشبورد</h1>
        <div className="flex gap-2">
          <Link href="/reservations" className="btn-secondary text-sm">
            رزروها
          </Link>
          <Link href="/customers" className="btn-secondary text-sm">
            مشتریان
          </Link>
          <Link href="/reports" className="btn-secondary text-sm">
            گزارش‌ها
          </Link>
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi
          title="درآمد امروز"
          value={formatToman(data.todayRevenue, { unit: false })}
          unit="تومان"
          accent="brand"
        />
        <Kpi
          title="پرداخت‌شده"
          value={formatToman(data.todayPaid, { unit: false })}
          unit="تومان"
          accent="success"
        />
        <Kpi
          title="سشن‌های امروز"
          value={String(data.todaySessions)}
          unit="سشن"
          accent="info"
        />
        <Kpi
          title="در حال بازی"
          value={String(data.activeSessions)}
          unit={`از ${data.devices.length}`}
          accent="warning"
        />
      </div>

      {/* Device grid */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold">دستگاه‌ها</h2>
          <div className="text-sm text-fg-muted">
            {data.devices.filter((d) => d.device.status === "free").length} دستگاه آزاد
          </div>
        </div>

        {data.devices.length === 0 ? (
          <div className="card p-10 text-center text-fg-muted">
            هنوز دستگاهی تعریف نشده.{" "}
            <Link href="/admin/devices" className="text-brand underline">
              اضافه کردن دستگاه
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {data.devices.map(({ device, session }) => (
              <DeviceCard
                key={device.id}
                device={device}
                session={session}
                tariffs={data.tariffs}
                recentCustomers={data.recentCustomers}
                upcomingReservation={data.upcoming[device.id] ?? null}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Kpi({
  title,
  value,
  unit,
  accent,
}: {
  title: string;
  value: string;
  unit?: string;
  accent: "brand" | "success" | "info" | "warning";
}) {
  const colors = {
    brand: "text-brand bg-brand/10",
    success: "text-success bg-success/10",
    info: "text-info bg-info/10",
    warning: "text-warning bg-warning/10",
  };
  return (
    <div className="card p-4 sm:p-5">
      <div className={`inline-flex h-8 w-8 rounded-lg items-center justify-center mb-2 ${colors[accent]}`}>
        <DotIcon />
      </div>
      <div className="text-xs text-fg-muted">{title}</div>
      <div className="text-xl sm:text-2xl font-bold mt-0.5">
        {value}
        {unit && <span className="text-xs text-fg-muted mr-1">{unit}</span>}
      </div>
    </div>
  );
}

function DotIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="12" cy="12" r="6" />
    </svg>
  );
}
