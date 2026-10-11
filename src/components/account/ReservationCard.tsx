/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import type { ReservationView } from "@/lib/reservations";
import { TEST_PAYMENT } from "@/lib/reservation-labels";
import { toPersianDigits } from "@/lib/format";

// One reservation in the customer's list / dashboard. All labels come pre-formatted
// from the server view.
export function ReservationCard({ r }: { r: ReservationView }) {
  const title = r.game?.title ?? r.device.name;
  return (
    <Link
      href={`/account/reservations/${r.id}`}
      className="card p-4 flex gap-3 hover:border-border-strong transition-colors"
    >
      {r.game?.coverImage ? (
        <img src={r.game.coverImage} alt="" className="h-14 w-14 rounded-xl object-cover shrink-0" />
      ) : (
        <div
          className="h-14 w-14 rounded-xl shrink-0 flex items-center justify-center text-xl font-bold text-white"
          style={{ backgroundColor: r.platform?.color ?? r.device.color }}
        >
          {title.charAt(0)}
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div className="font-semibold truncate">{title}</div>
          <span className={`${r.statusBadge} shrink-0`}>{r.statusLabel}</span>
        </div>
        <div className="text-sm text-fg-muted truncate">
          {r.platform ? `${r.platform.icon ?? ""} ${r.platform.shortName}، ` : ""}
          {r.device.name}
        </div>
        <div className="text-sm mt-1">{r.whenLabel}</div>
        <div className="flex flex-wrap items-center gap-1.5 mt-2 text-xs text-fg-muted">
          <span>
            {toPersianDigits(r.hours)} ساعت، {toPersianDigits(r.players)} نفر
          </span>
          {/* "none" with an amount = never paid (canceled/expired hold): no deposit badge. */}
          {r.depositStatus !== "none" ? (
            <span className={r.depositBadge}>بیعانه: {r.depositLabel}</span>
          ) : r.depositAmount === 0 ? (
            <span className={r.depositBadge}>{r.depositLabel}</span>
          ) : null}
          {r.depositIsTest && <span className={TEST_PAYMENT.badge}>{TEST_PAYMENT.label}</span>}
          {r.code && <span className="font-mono dir-ltr ms-auto">{r.code}</span>}
        </div>
      </div>
    </Link>
  );
}
