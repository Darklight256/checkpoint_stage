import Link from "next/link";
import { requireCustomerPage } from "@/lib/customer-auth";
import { listCustomerReservations } from "@/lib/reservations";
import { formatToman, toPersianDigits } from "@/lib/format";
import { ReservationCard } from "@/components/account/ReservationCard";

export const dynamic = "force-dynamic";

export default async function AccountDashboard() {
  const c = await requireCustomerPage("/account");
  const upcoming = await listCustomerReservations(c.id, "upcoming");
  const next = upcoming[0];

  return (
    <div className="space-y-5">
      {!c.profileCompletedAt && (
        <div className="card p-4 border-warning/40 bg-warning/10 flex items-center justify-between gap-3">
          <div className="text-sm">
            <div className="font-semibold">مشخصات شما کامل نیست</div>
            <div className="text-fg-muted mt-0.5">برای رزرو سریع‌تر، نام و اطلاعات خود را تکمیل کنید.</div>
          </div>
          <Link href="/account/profile" className="btn-secondary text-sm shrink-0">تکمیل</Link>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Stat label="رزروهای پیش‌رو" value={toPersianDigits(upcoming.length)} />
        <Stat
          label="موجودی کیف پول"
          value={formatToman(c.walletBalance, { unit: false })}
          unit="تومان"
          success={c.walletBalance > 0}
        />
      </div>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold">رزرو بعدی شما</h2>
          <Link href="/account/reservations" className="text-sm text-brand hover:underline">همه‌ی رزروها</Link>
        </div>
        {next ? (
          <div className="space-y-2">
            <ReservationCard r={next} />
            {next.status === "pending_payment" && (
              <Link href={`/reserve/checkout/${next.id}`} className="btn-primary w-full">تکمیل پرداخت بیعانه</Link>
            )}
          </div>
        ) : (
          <div className="card p-8 text-center">
            <div className="text-4xl mb-2">🎮</div>
            <div className="font-semibold">رزرو فعالی ندارید</div>
            <p className="text-fg-muted text-sm mt-1">سیستم و ساعت دلخواهتان را آنلاین رزرو کنید.</p>
          </div>
        )}
      </section>

      <Link href="/reserve" className="btn-primary w-full h-12 text-base">+ رزرو جدید</Link>
    </div>
  );
}

function Stat({ label, value, unit, success }: { label: string; value: string; unit?: string; success?: boolean }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className={`text-xl font-bold mt-0.5 tabular-nums ${success ? "text-success" : ""}`}>
        {value}
        {unit && <span className="text-xs text-fg-muted mr-1">{unit}</span>}
      </div>
    </div>
  );
}
