"use client";

// "+ رزرو دستی" on /reservations: book a slot for an existing / new customer,
// or block hours without a customer. Same engine as online booking (deposit 0).

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "../Modal";
import { cn } from "@/lib/cn";
import { toPersianDigits } from "@/lib/format";
import {
  getStaffAvailability,
  createManualReservation,
  searchCustomersForBooking,
} from "@/actions/staff-reservations";
import type { StaffDeviceSlots } from "@/lib/reservations";
import type { BookableDate } from "@/lib/reservation-time";
import { ErrorBox } from "./ReservationActions";

type Customer = { id: string; fullName: string; phone: string | null };

export function ManualBookingButton({ date }: { date: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-primary">
        + رزرو دستی
      </button>
      {open && <ManualBookingModal initialDate={date} onClose={() => setOpen(false)} />}
    </>
  );
}

function ManualBookingModal({ initialDate, onClose }: { initialDate: string; onClose: () => void }) {
  const router = useRouter();
  const [loading, startLoad] = useTransition();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [date, setDate] = useState(initialDate);
  const [dates, setDates] = useState<BookableDate[]>([]);
  const [devices, setDevices] = useState<StaffDeviceSlots[]>([]);
  const [games, setGames] = useState<{ id: string; title: string }[]>([]);
  const [maxHours, setMaxHours] = useState(12);

  const [deviceId, setDeviceId] = useState("");
  const [startIdx, setStartIdx] = useState<number | null>(null);
  const [hours, setHours] = useState(1);
  const [players, setPlayers] = useState(1);
  const [gameId, setGameId] = useState("");
  const [block, setBlock] = useState(false);
  const [note, setNote] = useState("");

  const [newCustomer, setNewCustomer] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [picked, setPicked] = useState<Customer | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");

  // (Re)load the slot grid whenever the date changes.
  useEffect(() => {
    startLoad(async () => {
      const r = await getStaffAvailability(date);
      if (!r.ok) return setError(r.error);
      setDates(r.dates);
      setDevices(r.devices);
      setGames(r.games);
      setMaxHours(r.maxHours);
      if (r.date !== date) setDate(r.date);
      setDeviceId((cur) => (r.devices.some((d) => d.id === cur) ? cur : r.devices[0]?.id ?? ""));
      setStartIdx(null);
    });
  }, [date]);

  // Debounced customer search.
  useEffect(() => {
    if (newCustomer || picked || q.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      const r = await searchCustomersForBooking(q);
      setResults(r.ok ? r.customers : []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, newCustomer, picked]);

  const device = devices.find((d) => d.id === deviceId);
  const slots = device?.slots ?? [];
  // Longest contiguous free run from the chosen start (capped by maxHours).
  let maxRun = 0;
  if (startIdx !== null) {
    while (maxRun < maxHours && slots[startIdx + maxRun]?.available) maxRun++;
  }

  function pickDevice(id: string) {
    setDeviceId(id);
    setStartIdx(null);
  }

  function pickStart(i: number) {
    setStartIdx(i);
    setHours(1);
  }

  const customerReady = block || !!picked || (newCustomer && phone.trim().length > 0);
  const canSubmit = !!device && startIdx !== null && hours >= 1 && hours <= maxRun && customerReady;

  function submit() {
    if (!device || startIdx === null) return;
    setError(null);
    start(async () => {
      const r = await createManualReservation({
        deviceId: device.id,
        startsAt: slots[startIdx].startsAt,
        hours,
        players,
        gameId: gameId || null,
        block,
        note: note.trim() || undefined,
        ...(block
          ? {}
          : picked
            ? { customerId: picked.id }
            : { customerPhone: phone.trim(), customerName: name.trim() }),
      });
      if (!r.ok) return setError(r.error);
      onClose();
      router.push(`/reservations?date=${date}`);
      router.refresh();
    });
  }

  return (
    <Modal open onClose={onClose} title="رزرو دستی / مسدود کردن زمان" size="lg">
      <div className="space-y-4">
        {/* Date */}
        <div>
          <label className="label">تاریخ</label>
          <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
            {dates.map((d) => (
              <button
                key={d.date}
                type="button"
                onClick={() => setDate(d.date)}
                className={cn(
                  "btn text-xs px-3 py-1.5 shrink-0",
                  d.date === date ? "bg-brand text-white" : "btn-secondary",
                )}
              >
                {d.isToday ? `امروز — ${d.label}` : d.label}
              </button>
            ))}
          </div>
        </div>

        {/* Device + slots */}
        <div>
          <label className="label">دستگاه</label>
          <select className="select" value={deviceId} onChange={(e) => pickDevice(e.target.value)}>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.label})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="label">ساعت شروع</label>
          {loading && devices.length === 0 ? (
            <div className="text-sm text-fg-muted">در حال بارگذاری…</div>
          ) : slots.length === 0 ? (
            <div className="text-sm text-fg-muted">برای این روز ساعتی تعریف نشده است.</div>
          ) : (
            <div className={cn("flex flex-wrap gap-1.5", loading && "opacity-50")}>
              {slots.map((s, i) => {
                const inRange = startIdx !== null && i >= startIdx && i < startIdx + hours;
                return (
                  <button
                    key={s.startsAt}
                    type="button"
                    disabled={!s.available}
                    title={s.reason}
                    onClick={() => pickStart(i)}
                    className={cn(
                      "rounded-lg border px-2.5 py-1.5 text-xs tabular-nums transition-colors",
                      inRange
                        ? "bg-brand text-white border-brand"
                        : s.available
                          ? "border-border hover:border-brand"
                          : "border-border text-fg-subtle line-through bg-bg-subtle cursor-not-allowed",
                    )}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">مدت (ساعت)</label>
            <select
              className="select"
              value={hours}
              disabled={startIdx === null}
              onChange={(e) => setHours(+e.target.value)}
            >
              {Array.from({ length: Math.max(1, maxRun) }, (_, i) => i + 1).map((h) => (
                <option key={h} value={h}>
                  {toPersianDigits(h)} ساعت
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">تعداد نفرات</label>
            <input
              type="number"
              className="input text-center"
              min={1}
              max={12}
              value={players}
              onChange={(e) => setPlayers(Math.min(12, Math.max(1, Math.round(+e.target.value) || 1)))}
            />
          </div>
        </div>

        <div>
          <label className="label">بازی (اختیاری)</label>
          <select className="select" value={gameId} onChange={(e) => setGameId(e.target.value)}>
            <option value="">— بدون بازی مشخص —</option>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center gap-2 cursor-pointer text-sm">
          <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} className="h-4 w-4" />
          مسدود کردن زمان (بدون مشتری)
        </label>

        {/* Customer */}
        {!block && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="label mb-0">مشتری</label>
              <button
                type="button"
                className="text-xs text-brand hover:underline"
                onClick={() => {
                  setNewCustomer((v) => !v);
                  setPicked(null);
                }}
              >
                {newCustomer ? "جستجوی مشتری موجود" : "+ مشتری جدید"}
              </button>
            </div>

            {newCustomer ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 bg-bg-subtle rounded-xl">
                <input
                  className="input dir-ltr text-left"
                  placeholder="09…"
                  inputMode="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <input
                  className="input"
                  placeholder="نام و نام خانوادگی"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <p className="text-xs text-fg-subtle sm:col-span-2">
                  اگر این شماره قبلاً ثبت شده باشد، همان مشتری انتخاب می‌شود.
                </p>
              </div>
            ) : picked ? (
              <div className="flex items-center justify-between gap-2 bg-brand/10 rounded-xl px-3 py-2 text-sm">
                <span className="min-w-0 truncate">
                  {picked.fullName}
                  {picked.phone && <span className="text-fg-muted dir-ltr inline-block mr-2">{picked.phone}</span>}
                </span>
                <button type="button" className="text-xs text-brand hover:underline shrink-0" onClick={() => setPicked(null)}>
                  تغییر
                </button>
              </div>
            ) : (
              <>
                <input
                  className="input"
                  placeholder="جستجو با نام یا شماره موبایل..."
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
                {results.length > 0 && (
                  <div className="border border-border rounded-xl divide-y divide-border max-h-44 overflow-y-auto">
                    {results.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setPicked(c);
                          setQ("");
                        }}
                        className="w-full text-right px-3 py-2 hover:bg-bg-subtle text-sm"
                      >
                        <div>{c.fullName}</div>
                        {c.phone && <div className="text-xs text-fg-muted dir-ltr text-right">{c.phone}</div>}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <div>
          <label className="label">یادداشت (اختیاری)</label>
          <input
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder={block ? "مثلاً: تعمیر دستگاه، رویداد" : "مثلاً: رزرو تلفنی"}
          />
        </div>

        <ErrorBox error={error} />

        <div className="flex gap-2 pt-2">
          <button className="btn-secondary flex-1" onClick={onClose} disabled={pending}>
            انصراف
          </button>
          <button className="btn-primary flex-[2]" onClick={submit} disabled={pending || !canSubmit}>
            {pending ? "..." : block ? "مسدود کردن زمان" : "ثبت رزرو"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
