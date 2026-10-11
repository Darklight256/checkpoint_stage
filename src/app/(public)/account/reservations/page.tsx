import Link from "next/link";
import { requireCustomerPage } from "@/lib/customer-auth";
import { listCustomerReservations, type CustomerReservationFilter } from "@/lib/reservations";
import { cn } from "@/lib/cn";
import { ReservationCard } from "@/components/account/ReservationCard";

export const dynamic = "force-dynamic";

const FILTERS: { key: CustomerReservationFilter; label: string }[] = [
  { key: "all", label: "همه" },
  { key: "upcoming", label: "پیش‌رو" },
  { key: "past", label: "گذشته" },
  { key: "canceled", label: "لغو و منقضی" },
];

export default async function MyReservations(props: { searchParams: Promise<{ filter?: string }> }) {
  const sp = await props.searchParams;
  const filter = FILTERS.find((f) => f.key === sp.filter)?.key ?? "all";
  const qs = filter === "all" ? "" : `?filter=${filter}`;
  const c = await requireCustomerPage("/account/reservations" + qs);
  const rows = await listCustomerReservations(c.id, filter);

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1" style={{ scrollbarWidth: "none" }}>
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={f.key === "all" ? "/account/reservations" : `/account/reservations?filter=${f.key}`}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm border transition-colors",
              f.key === filter ? "bg-brand/10 text-brand border-brand/40" : "text-fg-muted border-border hover:text-fg",
            )}
          >
            {f.label}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="card p-10 text-center">
          <div className="text-4xl mb-2">🗓️</div>
          <div className="font-semibold">{filter === "all" ? "هنوز رزروی ندارید" : "رزروی در این بخش نیست"}</div>
          <p className="text-fg-muted text-sm mt-1 mb-4">سیستم و ساعت دلخواهتان را آنلاین رزرو کنید.</p>
          <Link href="/reserve" className="btn-primary">+ رزرو جدید</Link>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <ReservationCard key={r.id} r={r} />
          ))}
        </div>
      )}
    </div>
  );
}
