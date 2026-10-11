import { prisma } from "@/lib/prisma";
import { WorkerDeviceCard } from "@/components/worker/WorkerDeviceCard";
import { priceSession } from "@/lib/session-pricing";
import { formatToman, toPersianDigits } from "@/lib/format";
import { startOfDay } from "@/lib/jalali";
import { upcomingReservationChips } from "@/components/staff/upcoming";
import { listReservationsForStaff } from "@/actions/staff-reservations";
import { ReservationActions } from "@/components/staff/ReservationActions";
import { TEST_PAYMENT } from "@/lib/reservation-labels";
import type { StaffReservationRow } from "@/lib/reservations";

export const dynamic = "force-dynamic";

export default async function WorkerHome() {
  const [devices, tariffs, recentCustomers, upcoming, reservations] = await Promise.all([
    prisma.device.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }),
    prisma.tariff.findMany({
      where: { active: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    }),
    prisma.customer.findMany({
      orderBy: { totalSessions: "desc" },
      take: 8,
      select: { id: true, fullName: true, phone: true },
    }),
    upcomingReservationChips(),
    listReservationsForStaff({ filter: "upcoming" }),
  ]);
  // Today's reservations still to arrive (blocks and started ones are not shown).
  const todayReservations = reservations.ok
    ? reservations.rows.filter((r) => r.source !== "block" && (r.status === "confirmed" || r.status === "pending"))
    : [];

  const activeSessions = await prisma.session.findMany({
    where: { status: { in: ["active", "paused"] } },
    include: { tariff: true, device: true, pauses: true, players: { include: { customer: true } } },
  });

  // Today's collected amount (paid)
  const todayStart = startOfDay();
  const todayPayments = await prisma.payment.aggregate({
    where: { status: "completed", paidAt: { gte: todayStart } },
    _sum: { amount: true },
  });

  const now = new Date();
  const cards = devices.map((dev) => {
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
        playerNames: session.players
          .map((p) => p.customer?.fullName ?? p.displayName)
          .filter((x): x is string => Boolean(x)),
      },
    };
  });

  const busy = cards.filter((c) => c.session).length;
  const free = devices.length - busy;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="آزاد" value={String(free)} accent="text-success" />
        <Stat label="در حال بازی" value={String(busy)} accent="text-info" />
        <Stat label="دریافتی امروز" value={formatToman(todayPayments._sum.amount ?? 0, { unit: false })} accent="text-brand" small />
      </div>

      {todayReservations.length > 0 && <TodayReservations rows={todayReservations} />}

      {devices.length === 0 ? (
        <div className="card p-8 text-center text-fg-muted">دستگاهی تعریف نشده است.</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {cards.map(({ device, session }) => (
            <WorkerDeviceCard
              key={device.id}
              device={device}
              session={session}
              tariffs={tariffs}
              recentCustomers={recentCustomers}
              upcomingReservation={upcoming[device.id] ?? null}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TodayReservations({ rows }: { rows: StaffReservationRow[] }) {
  return (
    <div className="card p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">رزروهای امروز</h2>
        <span className="text-xs text-fg-muted">{toPersianDigits(rows.length)} رزرو</span>
      </div>
      <div className="divide-y divide-border">
        {rows.map((r) => (
          <div key={r.id} className="py-2.5 first:pt-0 last:pb-0 space-y-2">
            <div className="flex items-center gap-3">
              <div
                className="h-9 w-9 rounded-lg flex items-center justify-center font-bold text-white text-[11px] shrink-0"
                style={{ background: r.device.color }}
              >
                {r.device.label}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold tabular-nums">{r.timeRangeLabel}</div>
                <div className="text-xs text-fg-muted truncate">
                  {r.customerName ?? "—"}، {toPersianDigits(r.players)} نفر
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                {r.depositAmount > 0 && (
                  <span className={r.depositBadge}>
                    بیعانه {formatToman(r.depositAmount, { unit: false })}
                  </span>
                )}
                {r.depositIsTest && <span className={TEST_PAYMENT.badge}>{TEST_PAYMENT.label}</span>}
              </div>
            </div>
            <ReservationActions row={r} actions={["checkin"]} sessionBasePath="/worker/sessions" openSessionOnCheckIn size="lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, accent, small }: { label: string; value: string; accent: string; small?: boolean }) {
  return (
    <div className="card p-3 text-center">
      <div className="text-[11px] text-fg-muted">{label}</div>
      <div className={`font-bold mt-0.5 ${small ? "text-base" : "text-2xl"} ${accent}`}>{value}</div>
    </div>
  );
}
