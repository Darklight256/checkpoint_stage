import type { ReservationView } from "@/lib/reservations";
import { toPersianDigits } from "@/lib/format";

// What / where / when of a reservation (checkout + failed pages). Labels come
// pre-formatted from the server view.
export function ReservationFacts({ v }: { v: ReservationView }) {
  const rows: [string, string][] = [
    ["زمان", v.whenLabel],
    ["سیستم", `${v.platform ? `${v.platform.icon ?? ""} ${v.platform.name} — `.trimStart() : ""}${v.device.name}`],
    ...(v.game ? ([["بازی", v.game.title]] as [string, string][]) : []),
    ["مدت و نفرات", `${toPersianDigits(v.hours)} ساعت، ${toPersianDigits(v.players)} نفر`],
  ];
  return (
    <dl className="space-y-2.5 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-start justify-between gap-4">
          <dt className="text-fg-muted shrink-0">{label}</dt>
          <dd className="font-medium text-left">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
