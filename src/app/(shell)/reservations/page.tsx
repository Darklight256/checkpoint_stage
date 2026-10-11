import Link from "next/link";
import { redirect } from "next/navigation";
import { listReservationsForStaff } from "@/actions/staff-reservations";
import { addDays } from "@/lib/reservation-time";
import { formatToman, toPersianDigits } from "@/lib/format";
import { reservationSourceLabel, TEST_PAYMENT } from "@/lib/reservation-labels";
import type { StaffReservationFilter, StaffReservationRow } from "@/lib/reservations";
import { cn } from "@/lib/cn";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import { ReservationActions, PaymentRefundButton } from "@/components/staff/ReservationActions";
import { ManualBookingButton } from "@/components/staff/ManualBookingButton";

export const dynamic = "force-dynamic";

const FILTERS: { id: StaffReservationFilter; label: string }[] = [
  { id: "all", label: "همه" },
  { id: "upcoming", label: "پیش‌رو" },
  { id: "refunds", label: "نیازمند عودت" },
];

function href(date: string, filter: StaffReservationFilter): string {
  const q = new URLSearchParams({ date });
  if (filter !== "all") q.set("filter", filter);
  return `/reservations?${q}`;
}

export default async function ReservationsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; filter?: string }>;
}) {
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.id === sp.filter)?.id ?? "all";
  const data = await listReservationsForStaff({ date: sp.date || null, filter });
  if (!data.ok) redirect("/login");

  const today = data.dates.find((d) => d.isToday)?.date ?? data.dates[0].date;
  const refunds = filter === "refunds";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">رزروها</h1>
          {data.pendingRefundCount > 0 && !refunds && (
            <Link href={href(data.date, "refunds")} className="badge-warning mt-1.5 hover:opacity-80">
              {toPersianDigits(data.pendingRefundCount)} عودت در انتظار ثبت
            </Link>
          )}
        </div>
        <ManualBookingButton date={data.date} />
      </div>

      {/* Filters */}
      <div className="flex gap-1.5 overflow-x-auto">
        {FILTERS.map((f) => (
          <Link
            key={f.id}
            href={href(data.date, f.id)}
            className={cn(
              "btn text-sm px-4 py-2 shrink-0",
              f.id === filter ? "bg-brand text-white" : "btn-secondary",
            )}
          >
            {f.label}
            {f.id === "refunds" && data.pendingRefundCount > 0 && (
              <span
                className={cn(
                  "min-w-5 h-5 px-1.5 rounded-full text-[11px] leading-5 text-center tabular-nums",
                  f.id === filter ? "bg-white/20" : "bg-warning/15 text-warning",
                )}
              >
                {toPersianDigits(data.pendingRefundCount)}
              </span>
            )}
          </Link>
        ))}
      </div>

      {/* Date navigation (not used by the refunds list, which spans all dates) */}
      {!refunds && (
        <div className="card p-3 flex flex-wrap items-center gap-2">
          <Link href={href(addDays(data.date, -1), filter)} className="btn-secondary text-sm" aria-label="روز قبل">
            → روز قبل
          </Link>
          <div className="flex-1 min-w-[10rem] text-center font-semibold">{data.dateLabel}</div>
          <Link href={href(addDays(data.date, 1), filter)} className="btn-secondary text-sm" aria-label="روز بعد">
            روز بعد ←
          </Link>
          <form action="/reservations" className="flex gap-2 w-full sm:w-auto">
            {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
            <JalaliDateInput name="date" defaultValue={data.date} className="flex-1 sm:w-40" />
            <button type="submit" className="btn-secondary text-sm">نمایش</button>
            {data.date !== today && (
              <Link href={href(today, filter)} className="btn-ghost text-sm">امروز</Link>
            )}
          </form>
        </div>
      )}

      {refunds && data.paymentRefunds.length > 0 && (
        <div className="space-y-2">
          <h2 className="font-semibold">عودت پرداخت‌های تکراری یا دیرهنگام</h2>
          {data.paymentRefunds.map((p) => (
            <div key={p.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{formatToman(p.amount)}</span>
                  {p.isTest && <span className={TEST_PAYMENT.badge}>{TEST_PAYMENT.label}</span>}
                  {p.code && <span className="text-xs text-fg-muted dir-ltr">{p.code}</span>}
                </div>
                <div className="text-sm">
                  {p.customerName ?? "—"}
                  {p.customerPhone && (
                    <a href={`tel:${p.customerPhone}`} className="text-fg-muted dir-ltr inline-block mr-2">
                      {p.customerPhone}
                    </a>
                  )}
                </div>
                <div className="text-xs text-fg-muted">پرداخت: {p.paidAtLabel ?? p.createdAtLabel}</div>
              </div>
              <PaymentRefundButton p={p} />
            </div>
          ))}
        </div>
      )}

      {refunds && data.paymentRefunds.length > 0 && data.rows.length > 0 && (
        <h2 className="font-semibold pt-2">عودت بیعانه‌ی رزروهای لغوشده</h2>
      )}

      {data.rows.length === 0 && !(refunds && data.paymentRefunds.length > 0) ? (
        <div className="card p-10 text-center text-fg-muted">
          {refunds ? "عودتی در انتظار ثبت نیست." : "برای این روز رزروی ثبت نشده است."}
        </div>
      ) : (
        <div className="space-y-2">
          {data.rows.map((r) => (
            <ReservationRow key={r.id} r={r} showDate={refunds} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReservationRow({ r, showDate }: { r: StaffReservationRow; showDate: boolean }) {
  const block = r.source === "block";
  const live = ["pending_payment", "confirmed", "pending", "started"].includes(r.status);
  return (
    <div
      className={cn(
        // Wraps instead of squeezing: actions drop below once the middle would go under 14rem.
        "card p-4 flex flex-wrap items-center gap-x-4 gap-y-3",
        r.deviceUnavailable && live && "ring-2 ring-danger/40",
        !live && r.refundStatus !== "pending" && "opacity-75",
      )}
    >
      {/* Time + device */}
      <div className="flex items-center gap-3 w-full sm:w-64 shrink-0">
        <div
          className="h-11 w-11 rounded-xl flex items-center justify-center font-bold text-white text-xs shrink-0"
          style={{ background: r.device.color }}
        >
          {r.device.label}
        </div>
        <div className="min-w-0">
          <div className="font-bold tabular-nums">{showDate ? r.whenLabel : r.timeRangeLabel}</div>
          <div className="text-xs text-fg-muted truncate">
            {r.device.name}، {toPersianDigits(r.hours)} ساعت
            {!block && <>، {toPersianDigits(r.players)} نفر</>}
          </div>
          {r.deviceUnavailable && live && <span className="badge-danger mt-1">دستگاه غیرفعال</span>}
        </div>
      </div>

      {/* Customer + game */}
      <div className="flex-1 min-w-[14rem] space-y-1 text-sm">
        {block ? (
          <div className="font-medium text-fg-muted">زمان مسدود</div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-2">
            {r.customer ? (
              <Link href={`/customers/${r.customer.id}`} className="font-medium hover:text-brand">
                {r.customer.fullName}
              </Link>
            ) : (
              <span className="font-medium">{r.customerName ?? "—"}</span>
            )}
            {(r.customer?.phone ?? r.customerPhone) && (
              <a href={`tel:${r.customer?.phone ?? r.customerPhone}`} className="text-fg-muted dir-ltr text-xs">
                {r.customer?.phone ?? r.customerPhone}
              </a>
            )}
          </div>
        )}
        <div className="text-xs text-fg-muted flex flex-wrap gap-x-2">
          {r.game && <span>🎮 {r.game}</span>}
          {r.code && <span className="dir-ltr">{r.code}</span>}
          <span>{reservationSourceLabel(r.source)}</span>
        </div>
        {r.staffNote && <div className="text-xs text-fg-muted">یادداشت: {r.staffNote}</div>}
        {r.status === "canceled" && r.cancelReason && (
          <div className="text-xs text-danger">لغو: {r.cancelReason}</div>
        )}
        {r.refundStatus === "pending" && (
          <div className="text-xs bg-warning/10 text-warning rounded-lg px-2 py-1 inline-block">
            عودت {formatToman(r.refundAmount)} — {r.refundMethodLabel}
            {r.refundDestination && <span className="dir-ltr font-mono mr-1">{r.refundDestination}</span>}
          </div>
        )}
      </div>

      {/* Badges + actions */}
      <div className="flex flex-col gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={r.statusBadge}>{r.statusLabel}</span>
          {r.depositAmount > 0 && (
            <span className={r.depositBadge}>
              بیعانه {formatToman(r.depositAmount, { unit: false })}، {r.depositLabel}
            </span>
          )}
          {r.depositIsTest && <span className={TEST_PAYMENT.badge}>{TEST_PAYMENT.label}</span>}
        </div>
        <ReservationActions row={r} />
      </div>
    </div>
  );
}
