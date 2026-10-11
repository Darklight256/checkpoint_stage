"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createReservation, quoteBooking } from "@/actions/reservations";
import type { ReservationQuote, SlotView } from "@/lib/reservations";
import { Modal } from "@/components/Modal";
import { cn } from "@/lib/cn";
import { formatToman, toPersianDigits } from "@/lib/format";

export interface PickerDevice {
  id: string;
  name: string;
  label: string;
  color: string;
  meta: string; // "تا ۴ نفر، ۱۲ ساعت آزاد" (server-formatted)
  slots: SlotView[];
}

type Selection = { deviceId: string; start: number; end: number }; // slot indexes, inclusive

const QUOTE_DEBOUNCE_MS = 350;

function loginAgain(router: ReturnType<typeof useRouter>) {
  router.push("/auth?next=" + encodeURIComponent(window.location.pathname + window.location.search));
}

// Wizard step 3: per-device hour pills + sticky summary bar. One tap selects an
// hour; a later tap on the same device extends the range when every hour in
// between is free and the total ≤ maxHours; any other tap restarts there.
// Prices, deposit and policy always come from the server quote.
export function SlotPicker({
  devices,
  gameId,
  players,
  playersLabel,
  dateLabel,
  maxHours,
  hint,
  children,
}: {
  devices: PickerDevice[];
  gameId: string;
  players: number;
  playersLabel: string;
  dateLabel: string;
  maxHours: number;
  hint: string;
  children?: React.ReactNode; // rendered under the list (collapsed full devices)
}) {
  const router = useRouter();
  const [sel, setSel] = useState<Selection | null>(null);
  const [quote, setQuote] = useState<{ key: string; quote?: ReservationQuote; error?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();

  const device = sel ? (devices.find((d) => d.id === sel.deviceId) ?? null) : null;
  const hours = sel ? sel.end - sel.start + 1 : 0;
  const input =
    sel && device ? { deviceId: device.id, gameId, startsAt: device.slots[sel.start].startsAt, hours, players } : null;
  const key = input ? `${input.deviceId}|${input.startsAt}|${input.hours}|${players}` : "";
  const current = quote && quote.key === key ? quote : null;
  const q = current?.quote ?? null;

  useEffect(() => {
    if (!input) return;
    let live = true;
    const t = setTimeout(async () => {
      const r = await quoteBooking(input);
      if (!live) return;
      if (!r.ok && r.error === "UNAUTHORIZED") return loginAgain(router);
      setQuote(r.ok ? { key, quote: r.quote } : { key, error: r.error });
    }, QUOTE_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [key]); // `key` captures everything in `input`

  function tap(d: PickerDevice, i: number) {
    setError(null);
    setSel((cur) => {
      if (cur?.deviceId === d.id) {
        if (cur.start === i && cur.end === i) return null; // tapping the only selected hour clears it
        const free = d.slots.slice(cur.start, i + 1).every((s) => s.available);
        if (i > cur.start && i - cur.start + 1 <= maxHours && free) return { ...cur, end: i };
      }
      return { deviceId: d.id, start: i, end: i };
    });
  }

  function book() {
    if (!input) return;
    start(async () => {
      const r = await createReservation(input);
      if (r.ok) {
        router.push(r.next);
        return;
      }
      if (r.error === "UNAUTHORIZED") return loginAgain(router);
      setConfirming(false);
      setSel(null);
      setError(r.error);
      router.refresh(); // the hours may have just been taken
    });
  }

  return (
    <>
      <p className="text-xs text-fg-muted">{hint}</p>

      <div className="space-y-3">
        {devices.map((d) => (
          <div key={d.id} className="card p-4">
            <div className="flex items-center gap-3 mb-3">
              <div
                className="h-10 w-10 rounded-xl flex items-center justify-center text-xs font-bold text-white shrink-0"
                style={{ background: d.color }}
              >
                {d.label}
              </div>
              <div className="min-w-0">
                <div className="font-semibold truncate">{d.name}</div>
                <div className="text-xs text-fg-muted">{d.meta}</div>
              </div>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
              {d.slots.map((s, i) => {
                const picked = sel?.deviceId === d.id && i >= sel.start && i <= sel.end;
                const [clock, ...rest] = s.label.split(" ");
                const note = !s.available ? (s.reason ?? "رزرو شده") : s.ownHold ? "نگه‌داشته برای شما" : null;
                return (
                  <button
                    key={s.startsAt}
                    type="button"
                    disabled={!s.available}
                    onClick={() => tap(d, i)}
                    aria-pressed={picked}
                    aria-label={note ? `${s.label} — ${note}` : s.label}
                    title={note ?? undefined}
                    className={cn(
                      "min-h-12 px-1 py-1 rounded-xl border flex flex-col items-center justify-center text-center leading-tight transition-colors",
                      picked
                        ? "bg-brand border-brand text-white shadow-sm"
                        : s.ownHold
                          ? "bg-brand/10 border-brand text-brand"
                          : s.available
                            ? "bg-bg-subtle border-border hover:border-brand hover:text-brand"
                            : "border-dashed border-border text-fg-subtle line-through cursor-not-allowed",
                    )}
                  >
                    <span className="text-sm font-medium tabular-nums">{clock}</span>
                    {rest.length > 0 && <span className="text-[10px] opacity-80">{rest.join(" ")}</span>}
                    {s.ownHold && <span className="text-[10px]">نگه‌داشته برای شما</span>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {children}

      {(sel || error) && <div className="h-44" aria-hidden />}

      {(sel || error) && (
        <div className="fixed bottom-0 inset-x-0 z-40 border-t border-border bg-bg-card/95 backdrop-blur shadow-2xl animate-slide_up pb-[env(safe-area-inset-bottom)]">
          <div className="max-w-3xl mx-auto px-4 py-3">
            {!sel || !device ? (
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm text-danger">{error}</div>
                <button onClick={() => setError(null)} className="btn-ghost text-sm shrink-0">باشه</button>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">
                      <bdi>{device.name}</bdi>
                      <span className="text-sm font-normal text-fg-muted">
                        {" "}— {toPersianDigits(hours)} ساعت، {playersLabel}
                      </span>
                    </div>
                    <div className="text-xs text-fg-muted truncate">
                      {q ? q.whenLabel : `${dateLabel}، از ${device.slots[sel.start].label}`}
                    </div>
                  </div>
                  <button onClick={() => setSel(null)} className="btn-icon h-8 w-8 -mt-1 shrink-0" aria-label="لغو انتخاب">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>

                <div className="flex items-end justify-between gap-3 mt-2">
                  <div className="text-sm min-w-0">
                    {current?.error ? (
                      <span className="text-danger">{current.error}</span>
                    ) : !q ? (
                      <span className="text-fg-muted">در حال محاسبه هزینه...</span>
                    ) : (
                      <>
                        <div className="text-fg-muted text-xs">
                          هزینه‌ی تخمینی <span className="tabular-nums">{formatToman(q.estimatedAmount)}</span>
                        </div>
                        <div className="font-bold tabular-nums">
                          {q.depositAmount > 0 ? `بیعانه ${formatToman(q.depositAmount)}` : "بدون بیعانه"}
                        </div>
                      </>
                    )}
                  </div>
                  <button
                    onClick={() => (q && q.depositAmount > 0 ? book() : setConfirming(true))}
                    disabled={!q || pending}
                    className="btn-primary h-11 px-5 shrink-0"
                  >
                    {pending ? "لطفاً صبر کنید..." : q && q.depositAmount === 0 ? "ثبت رزرو" : "ادامه و پرداخت بیعانه"}
                  </button>
                </div>
                {q && <div className="text-[11px] text-fg-muted mt-1.5">{q.policyText}</div>}
              </>
            )}
          </div>
        </div>
      )}

      <Modal
        open={confirming && !!q}
        onClose={() => !pending && setConfirming(false)}
        title="تأیید رزرو"
        description="این رزرو نیازی به پرداخت بیعانه ندارد."
        size="sm"
      >
        {q && (
          <>
            <dl className="bg-bg-subtle rounded-xl p-4 space-y-2 text-sm">
              {(
                [
                  ["سیستم", q.deviceName],
                  ["بازی", q.gameTitle ?? "—"],
                  ["زمان", q.whenLabel],
                  ["نفرات", playersLabel],
                  ["هزینه‌ی تخمینی (پرداخت در محل)", formatToman(q.estimatedAmount)],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-fg-muted shrink-0">{label}</dt>
                  <dd className="font-medium text-left">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-fg-muted mt-3">{q.policyText}</p>
            <div className="flex gap-2 mt-5">
              <button onClick={book} disabled={pending} className="btn-primary flex-1">
                {pending ? "در حال ثبت..." : "تأیید و ثبت رزرو"}
              </button>
              <button onClick={() => setConfirming(false)} disabled={pending} className="btn-secondary flex-1">
                بازگشت
              </button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
