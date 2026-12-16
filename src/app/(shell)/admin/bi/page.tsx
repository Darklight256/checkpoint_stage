import {requireManager} from "@/lib/auth"
import { prisma } from "@/lib/prisma";
import { formatToman, toPersianDigits } from "@/lib/format";
import { toJalali } from "@/lib/jalali";
import { JalaliDateInput } from "@/components/JalaliDateInput";

export const dynamic = "force-dynamic";

interface SP {
  from?: string;
  to?: string;
  fromTime?: string;
  toTime?: string;
}

// Combine an ISO date (yyyy-mm-dd) with HH:MM into a Date.
function combine(dateIso: string, hhmm: string, fallback: string): Date {
  const d = new Date(dateIso);
  const [h, m] = (hhmm || fallback).split(":").map((x) => parseInt(x, 10));
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}

const METHODS = [
  { id: "cash", label: "نقدی", color: "#22c55e", icon: "💵" },
  { id: "transfer", label: "کارت‌به‌کارت", color: "#14b8a6", icon: "🏦" },
  { id: "card", label: "کارتخوان / کارت", color: "#3b82f6", icon: "💳" },
  { id: "online", label: "درگاه آنلاین", color: "#a855f7", icon: "🌐" },
  { id: "wallet", label: "کیف پول", color: "#f59e0b", icon: "👛" },
];

export default async function BiDashboard(props: { searchParams: Promise<SP> }) {
  await requireManager();
  const sp = await props.searchParams;

  const today = new Date();
  const weekAgo = new Date(today);
  weekAgo.setDate(today.getDate() - 6);

  const fromIso = sp.from ?? weekAgo.toISOString().slice(0, 10);
  const toIso = sp.to ?? today.toISOString().slice(0, 10);
  const fromTime = sp.fromTime ?? "00:00";
  const toTime = sp.toTime ?? "23:59";

  const start = combine(fromIso, fromTime, "00:00");
  const end = combine(toIso, toTime, "23:59");

  const [payments, invoiceAgg, expenseAgg, sessionAgg, daily] = await Promise.all([
    prisma.payment.groupBy({
      by: ["method"],
      where: { status: "completed", paidAt: { gte: start, lte: end } },
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.invoice.aggregate({
      where: { createdAt: { gte: start, lte: end } },
      _sum: { totalAmount: true, paidAmount: true },
      _count: { id: true },
    }),
    prisma.expense.aggregate({
      where: { paidAt: { gte: start, lte: end } },
      _sum: { amount: true },
    }),
    prisma.session.aggregate({
      where: { status: "ended", endedAt: { gte: start, lte: end } },
      _sum: { durationMinutes: true },
      _count: { id: true },
    }),
    prisma.payment.findMany({
      where: { status: "completed", paidAt: { gte: start, lte: end } },
      select: { amount: true, method: true, paidAt: true },
    }),
  ]);

  const byMethod = new Map(payments.map((p) => [p.method, { amount: p._sum.amount ?? 0, count: p._count.id }]));
  const totalCollected = payments.reduce((a, p) => a + (p._sum.amount ?? 0), 0);
  const invoiced = invoiceAgg._sum.totalAmount ?? 0;
  const expenses = expenseAgg._sum.amount ?? 0;
  const profit = totalCollected - expenses;
  const sessions = sessionAgg._count.id;

  // Daily collected
  const dayMap = new Map<string, number>();
  for (const p of daily) {
    const k = p.paidAt.toISOString().slice(0, 10);
    dayMap.set(k, (dayMap.get(k) ?? 0) + p.amount);
  }
  const days = [...dayMap.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const maxDay = Math.max(1, ...days.map((d) => d[1]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">داشبورد فروش (BI)</h1>
        <p className="text-fg-muted text-sm mt-1">
          گزارش درآمد و تفکیک روش‌های پرداخت بر اساس بازه‌ی تاریخ و ساعت.
        </p>
      </div>

      {/* Filter */}
      <form className="card p-4 grid grid-cols-2 lg:grid-cols-5 gap-3 items-end" action="/admin/bi">
        <div>
          <label className="label">از تاریخ</label>
          <JalaliDateInput name="from" defaultValue={fromIso} />
        </div>
        <div>
          <label className="label">از ساعت</label>
          <input type="time" name="fromTime" defaultValue={fromTime} className="input dir-ltr" />
        </div>
        <div>
          <label className="label">تا تاریخ</label>
          <JalaliDateInput name="to" defaultValue={toIso} />
        </div>
        <div>
          <label className="label">تا ساعت</label>
          <input type="time" name="toTime" defaultValue={toTime} className="input dir-ltr" />
        </div>
        <button className="btn-primary h-11">اعمال فیلتر</button>
      </form>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi title="دریافتی کل" value={formatToman(totalCollected, { unit: false })} unit="تومان" accent="text-brand" big />
        <Kpi title="فاکتورشده" value={formatToman(invoiced, { unit: false })} unit="تومان" accent="text-info" />
        <Kpi title="هزینه‌ها" value={formatToman(expenses, { unit: false })} unit="تومان" accent="text-danger" />
        <Kpi title="سود تقریبی" value={formatToman(profit, { unit: false })} unit="تومان" accent={profit >= 0 ? "text-success" : "text-danger"} big />
      </div>

      {/* Method breakdown */}
      <div>
        <h2 className="text-lg font-semibold mb-3">تفکیک روش‌های پرداخت</h2>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {METHODS.map((m) => {
            const data = byMethod.get(m.id) ?? { amount: 0, count: 0 };
            const pct = totalCollected > 0 ? (data.amount / totalCollected) * 100 : 0;
            return (
              <div key={m.id} className="card p-4">
                <div className="flex items-center justify-between">
                  <span className="text-lg">{m.icon}</span>
                  <span className="text-xs text-fg-muted">{toPersianDigits(data.count)} تراکنش</span>
                </div>
                <div className="text-sm text-fg-muted mt-2">{m.label}</div>
                <div className="text-xl font-bold mt-0.5" style={{ color: m.color }}>
                  {formatToman(data.amount, { unit: false })}
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-bg-subtle overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, background: m.color }} />
                </div>
                <div className="text-xs text-fg-subtle mt-1">{toPersianDigits(Math.round(pct))}٪ از کل</div>
              </div>
            );
          })}
        </div>

        {/* Segmented total bar */}
        {totalCollected > 0 && (
          <div className="card p-4 mt-3">
            <div className="flex h-4 rounded-full overflow-hidden">
              {METHODS.map((m) => {
                const data = byMethod.get(m.id) ?? { amount: 0, count: 0 };
                const pct = (data.amount / totalCollected) * 100;
                if (pct <= 0) return null;
                return <div key={m.id} style={{ width: `${pct}%`, background: m.color }} title={`${m.label}: ${formatToman(data.amount)}`} />;
              })}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs">
              {METHODS.map((m) => (
                <div key={m.id} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: m.color }} />
                  <span className="text-fg-muted">{m.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Daily trend */}
      <div className="card p-5">
        <h2 className="font-semibold mb-4">روند دریافتی روزانه</h2>
        {days.length === 0 ? (
          <div className="text-sm text-fg-muted text-center py-6">در این بازه پرداختی ثبت نشده است.</div>
        ) : (
          <div className="overflow-x-auto">
            <div className="flex items-end gap-2 h-40 min-w-full" style={{ width: `max(100%, ${days.length * 2.5}rem)` }}>
              {days.map(([date, amt]) => (
                <div key={date} className="flex-1 flex flex-col items-center gap-1 min-w-[2rem]">
                  <div className="text-[10px] text-fg-muted tabular-nums whitespace-nowrap">
                    {formatToman(Math.round(amt / 1000), { unit: false })} هزار
                  </div>
                  <div className="w-full bg-brand/80 rounded-t transition-all" style={{ height: `${(amt / maxDay) * 100}%`, minHeight: "2px" }} title={formatToman(amt)} />
                  <div className="text-[9px] text-fg-subtle truncate w-full text-center">{toJalali(new Date(date)).slice(5)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi title="تعداد سشن" value={toPersianDigits(sessions)} accent="text-info" />
        <Kpi title="میانگین هر سشن" value={sessions > 0 ? formatToman(Math.round(invoiced / sessions), { unit: false }) : "—"} unit="تومان" accent="text-brand" />
        <Kpi title="تعداد فاکتور" value={toPersianDigits(invoiceAgg._count.id)} accent="text-info" />
        <Kpi title="مانده دریافتی" value={formatToman(Math.max(0, invoiced - (invoiceAgg._sum.paidAmount ?? 0)), { unit: false })} unit="تومان" accent="text-warning" />
      </div>
    </div>
  );
}

function Kpi({ title, value, unit, accent, big }: { title: string; value: string; unit?: string; accent: string; big?: boolean }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-fg-muted">{title}</div>
      <div className={`font-bold mt-1 ${big ? "text-2xl" : "text-xl"} ${accent}`}>
        {value}
        {unit && <span className="text-xs text-fg-muted mr-1">{unit}</span>}
      </div>
    </div>
  );
}
