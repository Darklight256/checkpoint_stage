import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { haversineMeters } from "@/lib/geo";
import { toPersianDigits } from "@/lib/format";
import { toJalaliDateTime } from "@/lib/jalali";

export const dynamic = "force-dynamic";

const AT_LOCATION_RADIUS_M = 150; // within this distance of the shop = "at work"

function timeAgo(d: Date): string {
  const s = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (s < 60) return `${toPersianDigits(s)} ثانیه پیش`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${toPersianDigits(m)} دقیقه پیش`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${toPersianDigits(h)} ساعت پیش`;
  return `${toPersianDigits(Math.floor(h / 24))} روز پیش`;
}

function fmtDistance(m: number): string {
  return m < 1000 ? `${toPersianDigits(Math.round(m))} متر` : `${toPersianDigits((m / 1000).toFixed(1))} کیلومتر`;
}

export default async function TrackingPage() {
  const settings = await getSettings();
  const shopLat = settings.shopLat;
  const shopLng = settings.shopLng;

  const workers = await prisma.user.findMany({
    where: { role: { in: ["worker", "operator"] } },
    select: { id: true, fullName: true, username: true, role: true, active: true },
    orderBy: { fullName: "asc" },
  });

  // Latest location per worker
  const rows = await Promise.all(
    workers.map(async (w) => {
      const last = await prisma.workerLocation.findFirst({
        where: { userId: w.id },
        orderBy: { recordedAt: "desc" },
      });
      const distance = last ? haversineMeters(shopLat, shopLng, last.lat, last.lng) : null;
      const fresh = last ? Date.now() - last.recordedAt.getTime() < 15 * 60 * 1000 : false; // seen in last 15 min
      return { worker: w, last, distance, fresh };
    }),
  );

  const shopMap = `https://neshan.org/maps/iframe/@${shopLat},${shopLng},16z`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">ردیابی کارکنان</h1>
        <p className="text-fg-muted text-sm mt-1">
          آخرین موقعیت ثبت‌شده‌ی هر کارمند از اپلیکیشن موبایل و فاصله‌ی او تا مجموعه (شعاع حضور: {toPersianDigits(AT_LOCATION_RADIUS_M)} متر).
        </p>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card overflow-hidden min-h-[260px]">
          <iframe title="موقعیت مجموعه" src={shopMap} className="w-full h-full min-h-[260px] border-0" loading="lazy" referrerPolicy="origin" />
        </div>
        <div className="card p-5 flex flex-col justify-center">
          <div className="text-sm text-fg-muted">موقعیت مجموعه</div>
          <div className="font-mono text-sm dir-ltr mt-1">{shopLat.toFixed(5)}, {shopLng.toFixed(5)}</div>
          <div className="text-xs text-fg-subtle mt-3">
            برای دریافت موقعیت، کارمند باید با همان نام کاربری در اپلیکیشن «چک‌پوینت کارمند» وارد شده و اجازه‌ی موقعیت «همیشه» را داده باشد.
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {rows.length === 0 && (
          <div className="card p-8 text-center text-fg-muted">کارمندی تعریف نشده است.</div>
        )}
        {rows.map(({ worker, last, distance, fresh }) => {
          const atWork = distance != null && distance <= AT_LOCATION_RADIUS_M;
          const status = !last
            ? { label: "بدون موقعیت", cls: "badge-muted" }
            : !fresh
            ? { label: "آفلاین / قدیمی", cls: "badge-warning" }
            : atWork
            ? { label: "در محل کار ✓", cls: "badge-success" }
            : { label: "خارج از محل", cls: "badge-danger" };
          return (
            <div key={worker.id} className="card p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-full bg-brand/15 text-brand flex items-center justify-center font-bold shrink-0">
                    {worker.fullName.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{worker.fullName}</div>
                    <div className="text-xs text-fg-muted dir-ltr text-right">@{worker.username}</div>
                  </div>
                </div>
                <span className={status.cls}>{status.label}</span>
              </div>

              {last ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-sm">
                  <Stat label="فاصله تا مجموعه" value={distance != null ? fmtDistance(distance) : "—"} />
                  <Stat label="آخرین به‌روزرسانی" value={timeAgo(last.recordedAt)} />
                  <Stat label="باتری" value={last.battery != null ? `${toPersianDigits(last.battery)}٪` : "—"} />
                  <Stat label="دقت GPS" value={last.accuracy != null ? `${toPersianDigits(Math.round(last.accuracy))} متر` : "—"} />
                </div>
              ) : (
                <div className="text-sm text-fg-muted mt-3">هنوز موقعیتی از این کارمند دریافت نشده است.</div>
              )}

              <div className="flex flex-wrap items-center gap-2 mt-3">
                {last?.isMock && <span className="badge-danger text-xs">⚠ موقعیت جعلی (GPS spoof)</span>}
                {last && (
                  <>
                    <a href={`https://neshan.org/maps/@${last.lat},${last.lng},17z`} target="_blank" rel="noopener" className="btn-secondary text-xs">روی نقشه نشان</a>
                    <a href={`https://balad.ir/location?latitude=${last.lat}&longitude=${last.lng}`} target="_blank" rel="noopener" className="btn-secondary text-xs">روی نقشه بلد</a>
                    <span className="text-xs text-fg-subtle dir-ltr">{last.lat.toFixed(5)}, {last.lng.toFixed(5)} · {toJalaliDateTime(last.recordedAt)}</span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-bg-subtle rounded-lg px-3 py-2">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}
