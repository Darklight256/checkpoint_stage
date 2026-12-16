import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import Link from "next/link";
import { formatToman, formatDuration } from "@/lib/format";
import { toJalaliDateTime } from "@/lib/jalali";
import { WalletAdjuster } from "@/components/WalletAdjuster";
import { formatReservationWhen } from "@/lib/reservation-time";
import { reservationStatusLabel, depositStatusLabel, reservationSourceLabel, TEST_PAYMENT } from "@/lib/reservation-labels";

export const dynamic = "force-dynamic";

export default async function CustomerDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      _count: { select: { sessionPlayers: { where: { session: { status: "ended" } } } } },
      sessionPlayers: {
        include: {
          session: {
            include: {
              device: { select: { name: true, label: true } },
              invoice: true,
            },
          },
        },
        orderBy: { session: { startedAt: "desc" } },
        take: 50,
      },
      payments: { orderBy: { paidAt: "desc" }, take: 20 },
      reservations: {
        orderBy: { scheduledFor: "desc" },
        take: 10,
        include: { device: { select: { name: true } }, game: { select: { title: true } } },
      },
    },
  });
  if (!customer) notFound();

  const tags: string[] = (() => {
    try { return JSON.parse(customer.tags) as string[]; } catch { return []; }
  })();

  return (
    <div className="space-y-6">
      <Link href="/customers" className="text-sm text-fg-muted hover:text-fg">
        ← مشتریان
      </Link>

      <div className="flex flex-wrap items-start gap-4">
        <div className="h-16 w-16 rounded-2xl bg-brand/15 text-brand flex items-center justify-center text-2xl font-bold">
          {customer.fullName.charAt(0)}
        </div>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-bold">{customer.fullName}</h1>
          {customer.phone && (
            <a href={`tel:${customer.phone}`} className="text-fg-muted dir-ltr inline-block">
              {customer.phone}
            </a>
          )}
          <div className="flex flex-wrap gap-1.5 mt-2">
            {tags.map((t) => (
              <span key={t} className="badge-info">{t}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="بازی‌های پایان‌یافته" value={customer._count.sessionPlayers.toLocaleString("fa-IR")} />
        {!customer.totalSpent && customer._count.sessionPlayers > customer.totalSessions
          ? <Stat label="خرید ثبت‌شده" value="سهم نامشخص" />
          : <Stat label="خرید ثبت‌شده" value={formatToman(customer.totalSpent, { unit: false })} unit="تومان" />}
        <Stat label="کیف پول" value={formatToman(customer.walletBalance, { unit: false })} unit="تومان" accent={customer.walletBalance > 0 ? "success" : "muted"} />
        <Stat label="عضویت از" value={toJalaliDateTime(customer.createdAt).split(" ")[0]} />
      </div>

      <WalletAdjuster customerId={customer.id} />

      {customer.reservations.length > 0 && (
        <div className="card overflow-hidden">
          <div className="p-4 border-b border-border flex items-center justify-between">
            <h3 className="font-semibold">رزروها</h3>
            <Link href="/reservations" className="text-xs text-brand hover:underline">
              همه‌ی رزروها
            </Link>
          </div>
          <div className="divide-y divide-border">
            {customer.reservations.map((r) => {
              const st = reservationStatusLabel(r.status);
              const ds = depositStatusLabel(r.depositStatus, r.depositIsTest);
              return (
                <Link
                  key={r.id}
                  href={`/reservations?date=${r.businessDate ?? ""}`}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm hover:bg-bg-subtle"
                >
                  <div className="min-w-0">
                    <div className="font-medium">{formatReservationWhen(r)}</div>
                    <div className="text-xs text-fg-muted">
                      {r.device.name}
                      {r.game && <>، {r.game.title}</>}
                      {r.code && <>، <span className="dir-ltr inline-block">{r.code}</span></>}
                      {r.source !== "online" && <>، {reservationSourceLabel(r.source)}</>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className={st.badge}>{st.label}</span>
                    {r.depositAmount > 0 && (
                      <span className={ds.badge}>
                        بیعانه {formatToman(r.depositAmount, { unit: false })}، {ds.label}
                      </span>
                    )}
                    {r.depositIsTest && <span className={TEST_PAYMENT.badge}>{TEST_PAYMENT.label}</span>}
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="p-4 border-b border-border">
          <h3 className="font-semibold">تاریخچه سشن‌ها</h3>
        </div>
        {customer.sessionPlayers.length === 0 ? (
          <div className="p-10 text-center text-fg-muted">سابقه‌ای وجود ندارد</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-bg-subtle text-fg-muted">
                <tr>
                  <th className="text-right p-3 font-medium">دستگاه</th>
                  <th className="text-right p-3 font-medium">تاریخ</th>
                  <th className="text-right p-3 font-medium">مدت</th>
                  <th className="text-right p-3 font-medium">مبلغ</th>
                  <th className="text-right p-3 font-medium">فاکتور</th>
                </tr>
              </thead>
              <tbody>
                {customer.sessionPlayers.map((sp) => (
                  <tr key={sp.id} className="border-t border-border">
                    <td className="p-3 font-medium">{sp.session.device.name}</td>
                    <td className="p-3 text-fg-muted">
                      {toJalaliDateTime(sp.session.startedAt)}
                    </td>
                    <td className="p-3">
                      {sp.session.durationMinutes > 0
                        ? formatDuration(sp.session.durationMinutes)
                        : "—"}
                    </td>
                    <td className="p-3 tabular-nums">
                      {formatToman(sp.session.finalAmount, { unit: false })}
                    </td>
                    <td className="p-3">
                      {sp.session.invoice && (
                        <Link
                          href={`/invoices/${sp.session.invoice.id}`}
                          className="text-brand hover:underline text-xs"
                        >
                          {sp.session.invoice.code}
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  unit,
  accent,
}: { label: string; value: string; unit?: string; accent?: "success" | "muted" }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className={`text-xl font-bold mt-0.5 ${accent === "success" ? "text-success" : ""}`}>
        {value}
        {unit && <span className="text-xs text-fg-muted mr-1">{unit}</span>}
      </div>
    </div>
  );
}
