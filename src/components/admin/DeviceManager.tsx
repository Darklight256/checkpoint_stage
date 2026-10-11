"use client";

import { useState, useTransition } from "react";
import { Modal } from "../Modal";
import { createDevice, updateDevice, deleteDevice, setDeviceStatus } from "@/actions/devices";
import { useRouter } from "next/navigation";
import { toPersianDigits } from "@/lib/format";

type Device = {
  id: string;
  name: string;
  label: string;
  category: string;
  status: string;
  color: string;
  active: boolean;
  platformId: string | null;
  maxPlayers: number;
  reservable: boolean;
  depositPercent: number | null;
  gameCount: number;
};

type Platform = { id: string; name: string; shortName: string; icon: string | null; color: string; active: boolean };

// Also used for platform colors in the game catalog.
export const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#a855f7", "#06b6d4", "#ec4899", "#14b8a6"];

export function DeviceManager({
  devices,
  platforms,
  defaultDepositPercent,
}: {
  devices: Device[];
  platforms: Platform[];
  defaultDepositPercent: number;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Device | null>(null);
  const router = useRouter();

  function openNew() { setEditing(null); setOpen(true); }
  function openEdit(d: Device) { setEditing(d); setOpen(true); }

  return (
    <>
      <div className="flex justify-end mb-3">
        <button onClick={openNew} className="btn-primary">+ افزودن دستگاه</button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {devices.map((d) => (
          <div key={d.id} className="card p-4">
            <div className="flex items-start gap-3 mb-3">
              <div
                className="h-12 w-12 rounded-xl flex items-center justify-center font-bold text-white"
                style={{ background: d.color }}
              >
                {d.label}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold">{d.name}</div>
                <div className="text-xs text-fg-muted">
                  {d.category === "vip" ? "🌟 VIP" : "عادی"}
                </div>
              </div>
              {!d.active && (
                <span className="badge-danger">غیرفعال</span>
              )}
            </div>
            <ReservationInfo
              device={d}
              platform={platforms.find((p) => p.id === d.platformId)}
              defaultDepositPercent={defaultDepositPercent}
            />
            <StatusButtons device={d} />
            <div className="flex gap-2 mt-3">
              <button onClick={() => openEdit(d)} className="btn-secondary text-sm flex-1">
                ویرایش
              </button>
              <DeleteButton device={d} />
            </div>
          </div>
        ))}
      </div>

      {open && (
        <DeviceForm
          device={editing}
          platforms={platforms}
          defaultDepositPercent={defaultDepositPercent}
          onClose={() => setOpen(false)}
          onSaved={() => { setOpen(false); router.refresh(); }}
        />
      )}
    </>
  );
}

// Online-reservation summary: platform badge, booking state, capacity, deposit.
function ReservationInfo({
  device,
  platform,
  defaultDepositPercent,
}: {
  device: Device;
  platform?: Platform;
  defaultDepositPercent: number;
}) {
  // Why a reservable device still won't show up in /reserve.
  const missing = !platform
    ? "بدون دسته‌بندی"
    : !platform.active
      ? "دسته‌بندی غیرفعال"
      : device.gameCount === 0
        ? "بدون بازی"
        : !device.active || device.status === "out_of_service"
          ? "دستگاه غیرفعال"
          : null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 mb-3">
      {platform ? (
        <span className="badge border" style={{ color: platform.color, borderColor: platform.color }}>
          {platform.icon} {platform.shortName}
        </span>
      ) : (
        <span className="badge-muted">بدون دسته‌بندی</span>
      )}
      {!device.reservable ? (
        <span className="badge-muted">بدون رزرو آنلاین</span>
      ) : missing ? (
        <span className="badge-warning">رزرو آنلاین — {missing}</span>
      ) : (
        <span className="badge-success">رزرو آنلاین</span>
      )}
      <span className="text-xs text-fg-muted">
        تا {toPersianDigits(device.maxPlayers)} نفر، {toPersianDigits(device.gameCount)} بازی، بیعانه{" "}
        {toPersianDigits(device.depositPercent ?? defaultDepositPercent)}٪
      </span>
    </div>
  );
}

function StatusButtons({ device }: { device: Device }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const opts = [
    { id: "free", label: "آزاد" },
    { id: "reserved", label: "رزرو" },
    { id: "out_of_service", label: "خارج" },
  ];
  function set(s: string) {
    start(async () => {
      await setDeviceStatus(device.id, s);
      router.refresh();
    });
  }
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {opts.map((o) => (
        <button
          key={o.id}
          onClick={() => set(o.id)}
          disabled={pending || device.status === "in_use"}
          className={`btn text-xs py-1.5 ${device.status === o.id ? "bg-brand text-white" : "btn-secondary"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function DeleteButton({ device }: { device: Device }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  function handle() {
    if (!confirm(`دستگاه «${device.name}» غیرفعال شود؟`)) return;
    start(async () => {
      await deleteDevice(device.id);
      router.refresh();
    });
  }
  return (
    <button onClick={handle} disabled={pending || !device.active} className="btn-danger text-sm">
      حذف
    </button>
  );
}

function DeviceForm({
  device,
  platforms,
  defaultDepositPercent,
  onClose,
  onSaved,
}: {
  device: Device | null;
  platforms: Platform[];
  defaultDepositPercent: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [pending, start] = useTransition();
  const [name, setName] = useState(device?.name ?? "");
  const [label, setLabel] = useState(device?.label ?? "");
  const [category, setCategory] = useState(device?.category ?? "normal");
  const [color, setColor] = useState(device?.color ?? COLORS[0]);
  const [platformId, setPlatformId] = useState(device?.platformId ?? "");
  const [maxPlayers, setMaxPlayers] = useState(device?.maxPlayers ?? 4);
  const [reservable, setReservable] = useState(device?.reservable ?? true);
  // "" → settings.reservationDepositPercent
  const [deposit, setDeposit] = useState(device?.depositPercent == null ? "" : String(device.depositPercent));
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    const fields = {
      name,
      label,
      category,
      color,
      platformId: platformId || null,
      maxPlayers,
      reservable,
      depositPercent: deposit.trim() === "" ? null : Number(deposit),
    };
    start(async () => {
      const r = device ? await updateDevice(device.id, fields) : await createDevice(fields);
      if (!r.ok) return setError(r.error);
      onSaved();
    });
  }

  return (
    <Modal open onClose={onClose} title={device ? "ویرایش دستگاه" : "افزودن دستگاه"} size="md">
      <div className="space-y-3">
        <div>
          <label className="label">نام دستگاه</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">برچسب کوتاه</label>
          <input
            className="input"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="PS1"
          />
        </div>
        <div>
          <label className="label">دسته‌بندی</label>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="normal">عادی</option>
            <option value="vip">VIP</option>
          </select>
        </div>
        <div>
          <label className="label">رنگ</label>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`h-9 w-9 rounded-lg border-2 ${color === c ? "border-fg" : "border-transparent"}`}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>

        <div className="border-t border-border pt-3 space-y-3">
          <div className="text-sm font-semibold">رزرو آنلاین</div>
          <div>
            <label className="label">دسته‌بندی سیستم (پلتفرم)</label>
            <select className="select" value={platformId} onChange={(e) => setPlatformId(e.target.value)}>
              <option value="">— بدون دسته‌بندی —</option>
              {platforms.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.icon ? `${p.icon} ` : ""}
                  {p.name} ({p.shortName}){p.active ? "" : " — غیرفعال"}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">حداکثر نفرات</label>
              <input
                type="number"
                className="input"
                min={1}
                max={12}
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Math.round(+e.target.value) || 1)}
              />
            </div>
            <div>
              <label className="label">درصد بیعانه</label>
              <input
                type="number"
                className="input"
                min={0}
                max={100}
                value={deposit}
                onChange={(e) => setDeposit(e.target.value)}
                placeholder={`پیش‌فرض ${toPersianDigits(defaultDepositPercent)}٪`}
              />
            </div>
          </div>
          <p className="text-xs text-fg-subtle -mt-1">
            درصد بیعانه را خالی بگذارید تا از تنظیمات عمومی رزرو استفاده شود.
          </p>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={reservable}
              onChange={(e) => setReservable(e.target.checked)}
              className="h-4 w-4"
            />
            <span className="text-sm">قابل رزرو آنلاین</span>
          </label>
          {reservable && !platformId && (
            <p className="text-xs text-warning">برای نمایش در رزرو آنلاین، یک دسته‌بندی انتخاب کنید.</p>
          )}
        </div>

        {error && <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{error}</div>}

        <div className="flex gap-2 pt-2">
          <button onClick={onClose} className="btn-secondary flex-1">انصراف</button>
          <button
            onClick={submit}
            disabled={pending || !name || !label}
            className="btn-primary flex-[2]"
          >
            {pending ? "..." : "ذخیره"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
