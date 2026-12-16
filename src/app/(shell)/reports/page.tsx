import { requireManager } from "@/lib/auth"
import { prisma } from "@/lib/prisma";
import { formatToman, formatDuration } from "@/lib/format";
import { startOfDay, endOfDay, toJalali } from "@/lib/jalali";
import { JalaliDateInput } from "@/components/JalaliDateInput";

export const dynamic = "force-dynamic";

interface SearchParams {
  from?: string;
  to?: string;
}

export default async function ReportsPage(props: { searchParams: Promise<SearchParams> }) {
  await requireManager();
  const params = await props.searchParams;

  // Default to last 7 days
  const today = new Date();
  const sevenDaysAgo = new Date(today);
  sevenDaysAgo.setDate(today.getDate() - 7);
  const fromDate = params.from ? startOfDay(new Date(params.from)) : startOfDay(sevenDaysAgo);
  const toDate = params.to ? endOfDay(new Date(params.to)) : endOfDay(today);

  // Aggregate data
  const [
    invoices,
    sessions,
    expenses,
    devices,
    deviceSessions,
    topCustomers,
    paymentBreakdown,
  ] = await Promise.all([
    prisma.invoice.findMany({
      where: { createdAt: { gte: fromDate, lte: toDate } },
      select: { totalAmount: true, paidAmount: true, status: true, createdAt: true },
    }),
    prisma.session.findMany({
      where: {
        endedAt: { gte: fromDate, lte: toDate },
        status: "ended",
      },
      select: {
        id: true,
        deviceId: true,
        finalAmount: true,
        durationMinutes: true,
        startedAt: true,
        endedAt: true,
      },
    }),
    prisma.expense.aggregate({
      where: { paidAt: { gte: fromDate, lte: toDate } },
      _sum: { amount: true },
    }),
    prisma.device.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.session.groupBy({
      by: ["deviceId"],
      where: {
        endedAt: { gte: fromDate, lte: toDate },
        status: "ended",
      },
      _sum: { finalAmount: true, durationMinutes: true },
      _count: { id: true },
    }),
    prisma.sessionPlayer.groupBy({
      by: ["customerId"],
      where: {
        customerId: { not: null },
        session: { endedAt: { gte: fromDate, lte: toDate }, status: "ended" },
      },
      _count: { sessionId: true },
      orderBy: { _count: { sessionId: "desc" } },
      take: 10,
    }),
    prisma.payment.groupBy({
      by: ["method"],
      where: { status: "completed", paidAt: { gte: fromDate, lte: toDate } },
      _sum: { amount: true },
    }),
  ]);

  const totalRevenue = invoices.reduce((acc, i) => acc + i.totalAmount, 0);
  const totalPaid = invoices.reduce((acc, i) => acc + i.paidAmount, 0);
  const totalExpenses = expenses._sum.amount ?? 0;
  const totalSessions = sessions.length;
  const avgDuration = sessions.length
    ? sessions.reduce((acc, s) => acc + s.durationMinutes, 0) / sessions.length
    : 0;
  const profit = totalPaid - totalExpenses;

  // Daily breakdown
  const byDay = new Map<string, { count: number; revenue: number }>();
  for (const inv of invoices) {
    const key = inv.createdAt.toISOString().slice(0, 10);
    const cur = byDay.get(key) ?? { count: 0, revenue: 0 };
    cur.count++;
    cur.revenue += inv.totalAmount;
    byDay.set(key, cur);
  }
  const dailyRows = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));

  // Hourly breakdown (for "peak hours")
  const byHour = Array(24).fill(0);
  for (const s of sessions) {
    const h = s.startedAt.getHours();
    byHour[h]++;
  }
  const peakHourCount = Math.max(1, ...byHour);

  // Customer name lookup
  const topCustomerIds = topCustomers.map((c) => c.customerId).filter((x): x is string => Boolean(x));
  const customerMap = new Map(
    (await prisma.customer.findMany({ where: { id: { in: topCustomerIds } } }))
      .map((c) => [c.id, c]),
  );

  const deviceMap = new Map(devices.map((d) => [d.id, d]));

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">گزارش‌ها و آنالیز</h1>

      {/* Date filter */}
      <form className="card p-4 flex flex-wrap gap-3 items-end" action="/reports">
        <div className="min-w-[180px]">
          <label className="label">از تاریخ</label>
          <JalaliDateInput
            name="from"
            defaultValue={fromDate.toISOString().slice(0, 10)}
          />
        </div>
        <div className="min-w-[180px]">
          <label className="label">تا تاریخ</label>
          <JalaliDateInput
            name="to"
            defaultValue={toDate.toISOString().slice(0, 10)}
          />
        </div>
        <button className="btn-primary">اعمال</button>
      </form>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi label="درآمد کل" value={formatToman(totalRevenue, { unit: false })} unit="تومان" accent="brand" />
        <Kpi label="پرداخت‌شده" value={formatToman(totalPaid, { unit: false })} unit="تومان" accent="success" />
        <Kpi label="هزینه‌ها" value={formatToman(totalExpenses, { unit: false })} unit="تومان" accent="danger" />
        <Kpi
          label="سود خالص"
          value={formatToman(profit, { unit: false })}
          unit="تومان"
          accent={profit >= 0 ? "success" : "danger"}
        />
        <Kpi label="تعداد سشن" value={String(totalSessions)} accent="info" />
        <Kpi label="میانگین مدت" value={formatDuration(avgDuration)} accent="info" />
        <Kpi label="میانگین درآمد سشن" value={
          totalSessions > 0
            ? formatToman(Math.round(totalRevenue / totalSessions), { unit: false })
            : "—"
        } unit="تومان" accent="brand" />
        <Kpi label="مشتریان فعال" value={String(topCustomers.length)} accent="info" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Device performance */}
        <div className="card p-5">
          <h3 className="font-semibold mb-3">عملکرد دستگاه‌ها</h3>
          <div className="space-y-2">
            {deviceSessions.length === 0 ? (
              <div className="text-sm text-fg-muted text-center py-4">داده‌ای یافت نشد</div>
            ) : (
              deviceSessions
                .sort((a, b) => (b._sum.finalAmount ?? 0) - (a._sum.finalAmount ?? 0))
                .map((d) => {
                  const device = deviceMap.get(d.deviceId);
                  return (
                    <div key={d.deviceId} className="flex items-center gap-3">
                      <div
                        className="h-9 w-9 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0"
                        style={{ background: device?.color ?? "#999" }}
                      >
                        {device?.label ?? "?"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm">{device?.name}</div>
                        <div className="text-xs text-fg-muted">
                          {d._count.id} سشن • {formatDuration(d._sum.durationMinutes ?? 0)}
                        </div>
                      </div>
                      <div className="text-sm font-bold text-brand tabular-nums">
                        {formatToman(d._sum.finalAmount ?? 0, { unit: false })}
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>

        {/* Payment methods breakdown */}
        <div className="card p-5">
          <h3 className="font-semibold mb-3">روش‌های پرداخت</h3>
          <div className="space-y-3">
            {paymentBreakdown.length === 0 ? (
              <div className="text-sm text-fg-muted text-center py-4">پرداختی ثبت نشده</div>
            ) : (
              paymentBreakdown.map((p) => {
                const max = Math.max(...paymentBreakdown.map((x) => x._sum.amount ?? 0));
                const pct = max > 0 ? ((p._sum.amount ?? 0) / max) * 100 : 0;
                return (
                  <div key={p.method}>
                    <div className="flex justify-between text-sm mb-1">
                      <span>{METHOD_NAMES[p.method] ?? p.method}</span>
                      <span className="font-medium tabular-nums">
                        {formatToman(p._sum.amount ?? 0)}
                      </span>
                    </div>
                    <div className="h-2 bg-bg-subtle rounded-full overflow-hidden">
                      <div
                        className="h-full bg-brand rounded-full transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Peak hours */}
        <div className="card p-5">
          <h3 className="font-semibold mb-3">ساعات شلوغ</h3>
          <div className="grid grid-cols-12 gap-1 items-end h-32">
            {byHour.map((c, h) => (
              <div key={h} className="flex flex-col items-center gap-0.5">
                <div
                  className="w-full bg-brand rounded-t transition-all"
                  style={{ height: `${(c / peakHourCount) * 100}%` }}
                  title={`${h}:00 — ${c} سشن`}
                />
                {h % 3 === 0 && (
                  <div className="text-[10px] text-fg-muted dir-ltr">{h}</div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Top customers */}
        <div className="card p-5">
          <h3 className="font-semibold mb-3">مشتریان برتر</h3>
          <div className="space-y-2">
            {topCustomers.length === 0 ? (
              <div className="text-sm text-fg-muted text-center py-4">داده‌ای یافت نشد</div>
            ) : (
              topCustomers.map((c, i) => {
                const customer = customerMap.get(c.customerId!);
                if (!customer) return null;
                return (
                  <div key={c.customerId} className="flex items-center gap-3">
                    <div className="w-6 text-sm font-bold text-fg-muted">#{i + 1}</div>
                    <div className="flex-1">
                      <div className="font-medium text-sm">{customer.fullName}</div>
                      {customer.phone && (
                        <div className="text-xs text-fg-muted dir-ltr text-right">
                          {customer.phone}
                        </div>
                      )}
                    </div>
                    <div className="text-sm font-bold tabular-nums">
                      {c._count.sessionId} سشن
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Daily breakdown */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b border-border">
          <h3 className="font-semibold">گزارش روزانه</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-bg-subtle text-fg-muted">
              <tr>
                <th className="text-right p-3 font-medium">تاریخ</th>
                <th className="text-right p-3 font-medium">تعداد فاکتور</th>
                <th className="text-right p-3 font-medium">درآمد</th>
              </tr>
            </thead>
            <tbody>
              {dailyRows.map(([date, data]) => (
                <tr key={date} className="border-t border-border">
                  <td className="p-3">{toJalali(new Date(date))}</td>
                  <td className="p-3 tabular-nums">{data.count}</td>
                  <td className="p-3 tabular-nums font-medium">
                    {formatToman(data.revenue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const METHOD_NAMES: Record<string, string> = {
  cash: "نقدی",
  transfer: "کارت‌به‌کارت",
  card: "کارتخوان",
  online: "آنلاین",
  wallet: "کیف پول",
};

function Kpi({
  label,
  value,
  unit,
  accent,
}: {
  label: string;
  value: string;
  unit?: string;
  accent: "brand" | "success" | "info" | "warning" | "danger";
}) {
  const colors: Record<string, string> = {
    brand: "text-brand",
    success: "text-success",
    info: "text-info",
    warning: "text-warning",
    danger: "text-danger",
  };
  return (
    <div className="card p-4">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className={`text-xl font-bold mt-1 ${colors[accent]}`}>
        {value}
        {unit && <span className="text-xs text-fg-muted mr-1">{unit}</span>}
      </div>
    </div>
  );
}
