import { prisma } from "@/lib/prisma";
import { notFound, redirect } from "next/navigation";
import { priceSession, buildEndContext } from "@/lib/session-pricing";
import { LiveTimer } from "@/components/LiveTimer";
import { PauseResumeButton } from "@/components/PauseResumeButton";
import { EndSessionButton } from "@/components/EndSessionButton";
import { AddMenuOrder } from "@/components/AddMenuOrder";
import { CancelSessionButton } from "@/components/CancelSessionButton";
import { formatToman } from "@/lib/format";
import { toJalaliDateTime } from "@/lib/jalali";

export const dynamic = "force-dynamic";

export default async function SessionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await prisma.session.findUnique({
    where: { id },
    include: {
      device: true,
      tariff: true,
      pauses: { orderBy: { pausedAt: "desc" } },
      players: { include: { customer: true } },
      orders: { include: { menuItem: true } },
      invoice: true,
      reservation: { select: { code: true, depositAmount: true, depositStatus: true, depositIsTest: true } },
    },
  });
  if (!session) notFound();

  // If ended, redirect to invoice
  if (session.status === "ended" && session.invoice) {
    redirect(`/invoices/${session.invoice.id}`);
  }
  if (session.status === "canceled") {
    redirect("/panel");
  }

  const menuItems = await prisma.menuItem.findMany({
    where: { active: true },
    orderBy: { sortOrder: "asc" },
  });

  // Compute estimated cost
  const now = new Date();
  const openPause = session.pauses.find((p) => !p.resumedAt);

  const priceArgs = {
    startedAt: session.startedAt,
    status: session.status,
    numberOfPlayers: session.numberOfPlayers,
    manualMinutes: session.manualMinutes,
    pauses: session.pauses,
    deviceCategory: session.device.category,
    tariff: session.tariff,
    now,
  };
  const pricing = priceSession(priceArgs);
  const pausedMs = pricing.pausedMinutes * 60000;
  const endCtx = buildEndContext(priceArgs);

  const menuTotal = session.orders.reduce((acc, o) => acc + o.totalPrice, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className="h-12 w-12 rounded-xl flex items-center justify-center font-bold text-white"
            style={{ background: session.device.color }}
          >
            {session.device.label}
          </div>
          <div>
            <h1 className="text-xl font-bold">{session.device.name}</h1>
            <div className="text-sm text-fg-muted">
              شروع: {toJalaliDateTime(session.startedAt)}
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <PauseResumeButton id={session.id} status={session.status} />
          <EndSessionButton
            sessionId={session.id}
            ctx={endCtx}
            menuTotal={menuTotal}
            reservation={session.reservation?.depositStatus === "applied" ? session.reservation : null}
          />
          <CancelSessionButton id={session.id} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Live timer & cost */}
        <div className="lg:col-span-2 card p-6">
          <div className="grid grid-cols-2 gap-6">
            <div className="text-center">
              <div className="text-xs text-fg-muted mb-2">زمان بازی</div>
              <LiveTimer
                startedAt={session.startedAt}
                pausedMs={pausedMs}
                isPaused={session.status === "paused"}
                pausedAt={openPause?.pausedAt ?? null}
                className="text-4xl sm:text-5xl font-bold"
              />
              {session.status === "paused" && (
                <div className="mt-2 text-warning text-sm font-medium">⏸ متوقف</div>
              )}
            </div>
            <div className="text-center border-r border-border">
              <div className="text-xs text-fg-muted mb-2">هزینه تقریبی</div>
              <div className="text-4xl sm:text-5xl font-bold text-brand tabular-nums">
                {formatToman(pricing.total + menuTotal, { unit: false })}
              </div>
              <div className="text-xs text-fg-muted mt-1">تومان</div>
            </div>
          </div>

          {/* Breakdown */}
          <div className="mt-6 pt-4 border-t border-border space-y-1.5 text-sm">
            {pricing.breakdown.map((b, i) => (
              <div key={i} className="flex justify-between text-fg-muted">
                <span>{b.label}</span>
                <span className="tabular-nums">
                  {b.amount < 0
                    ? `- ${formatToman(-b.amount, { unit: false })}`
                    : formatToman(b.amount, { unit: false })}
                </span>
              </div>
            ))}
            {menuTotal > 0 && (
              <div className="flex justify-between text-fg-muted">
                <span>بوفه</span>
                <span className="tabular-nums">{formatToman(menuTotal, { unit: false })}</span>
              </div>
            )}
          </div>

          {pricing.appliedRules.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {pricing.appliedRules.map((r) => (
                <span key={r} className="badge-warning">{r}</span>
              ))}
            </div>
          )}
        </div>

        {/* Side info */}
        <div className="space-y-4">
          <div className="card p-5">
            <h3 className="font-semibold mb-3">بازیکنان ({session.numberOfPlayers})</h3>
            <div className="space-y-2">
              {session.players.length === 0 ? (
                <div className="text-sm text-fg-muted">بدون مشتری ثبت‌شده</div>
              ) : (
                session.players.map((p) => (
                  <div key={p.id} className="flex items-center gap-2 text-sm">
                    <div className="h-7 w-7 rounded-full bg-bg-subtle flex items-center justify-center text-xs">
                      {(p.customer?.fullName ?? p.displayName ?? "?").charAt(0)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="truncate">
                        {p.customer?.fullName ?? p.displayName}
                      </div>
                      {p.customer?.phone && (
                        <div className="text-xs text-fg-muted">{p.customer.phone}</div>
                      )}
                    </div>
                    {p.customer && (
                      <span className="badge-info text-xs">عضو</span>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="mt-3 pt-3 border-t border-border">
              <div className="text-xs text-fg-muted">تعرفه:</div>
              <div className="text-sm font-medium">{session.tariff.name}</div>
              <div className="text-xs text-fg-muted">
                {formatToman(session.tariff.hourlyRate)} / ساعت
              </div>
            </div>
          </div>

          <AddMenuOrder
            sessionId={session.id}
            menuItems={menuItems}
            orders={session.orders}
          />
        </div>
      </div>

      {session.notes && (
        <div className="card p-4">
          <div className="text-xs text-fg-muted mb-1">یادداشت:</div>
          <div className="text-sm">{session.notes}</div>
        </div>
      )}
    </div>
  );
}
