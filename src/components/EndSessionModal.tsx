"use client";

import { useMemo, useState, useTransition } from "react";
import { Modal } from "./Modal";
import { endSession } from "@/actions/sessions";
import { useRouter } from "next/navigation";
import { formatToman, toPersianDigits } from "@/lib/format";
import { calculatePrice } from "@/lib/pricing";
import type { EndPricingContext } from "@/lib/session-pricing";
import { reservationDepositApplied } from "@/lib/invoice-balance";

interface Props {
  sessionId: string;
  ctx: EndPricingContext;
  menuTotal: number;
  reservation?: { code: string | null; depositAmount: number; depositStatus: string; depositIsTest: boolean } | null;
  // Where to go after ending. "invoice" → `${redirectBase}/${invoiceId}`,
  // "session" → `${redirectBase}/${sessionId}` (worker collect view).
  redirectKind?: "invoice" | "session";
  redirectBase?: string;
  onClose: () => void;
}

export function EndSessionModal({
  sessionId,
  ctx,
  menuTotal,
  reservation,
  redirectKind = "invoice",
  redirectBase = "/invoices",
  onClose,
}: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [discount, setDiscount] = useState(0);
  const [minutes, setMinutes] = useState<number>(ctx.autoBilledMinutes);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isManual = minutes !== ctx.autoBilledMinutes;

  const pauseIntervals = useMemo(
    () => ctx.pauseWindows.map((w) => ({ start: new Date(w.start), end: new Date(w.end) })),
    [ctx],
  );

  const pricing = useMemo(() => {
    return calculatePrice({
      startedAt: new Date(ctx.startedAt),
      endedAt: new Date(ctx.endedAt),
      pausedMinutes: ctx.pausedMinutes,
      numberOfPlayers: ctx.numberOfPlayers,
      deviceCategory: ctx.deviceCategory,
      hourlyRate: ctx.hourlyRate,
      minimumCharge: ctx.minimumCharge,
      billingUnit: ctx.billingUnit,
      roundingRule: ctx.roundingRule as "up" | "down" | "nearest",
      extraPersonRate: ctx.extraPersonRate,
      pricingMode: ctx.pricingMode as "flat" | "tiered",
      perPersonRates: ctx.perPersonRates,
      // The displayed minutes are always what we charge → no drift between preview and charge.
      manualBilledMinutes: minutes,
      timeRules: ctx.timeRules,
      pauseIntervals,
      categoryRates: ctx.categoryRates,
      discountAmount: discount,
    });
  }, [ctx, minutes, discount, pauseIntervals]);

  const total = pricing.total + menuTotal;
  const depositApplied = reservationDepositApplied(total, reservation);
  const remaining = Math.max(0, total - depositApplied);

  function submit() {
    setError(null);
    start(async () => {
      try {
        const r = await endSession({
          id: sessionId,
          discountAmount: discount,
          notes: notes || undefined,
          // Always send the operator-confirmed minutes so the charge equals the preview.
          manualBilledMinutes: minutes,
        });
        const dest =
          redirectKind === "session"
            ? `${redirectBase}/${sessionId}`
            : `${redirectBase}/${r.invoiceId}`;
        router.push(dest);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "خطا در پایان سشن");
      }
    });
  }

  function stepMinutes(delta: number) {
    setMinutes((m) => Math.max(0, m + delta));
  }

  return (
    <Modal open onClose={onClose} title="پایان سشن و دریافت وجه" size="md">
      <div className="space-y-4">
        {/* Billed minutes (worker can fix the rounding) */}
        <div>
          <label className="label">زمان محاسبه (دقیقه)</label>
          <div className="flex items-center gap-2">
            <button type="button" className="btn-secondary h-11 w-11 p-0 text-lg" onClick={() => stepMinutes(-ctx.billingUnit || -15)}>
              −
            </button>
            <input
              type="number"
              className="input text-center font-bold text-lg"
              value={minutes}
              min={0}
              onChange={(e) => setMinutes(Math.max(0, Math.round(+e.target.value || 0)))}
            />
            <button type="button" className="btn-secondary h-11 w-11 p-0 text-lg" onClick={() => stepMinutes(ctx.billingUnit || 15)}>
              +
            </button>
          </div>
          <div className="flex items-center justify-between mt-1.5">
            <span className="text-xs text-fg-muted">
              محاسبه خودکار: {toPersianDigits(ctx.autoBilledMinutes)} دقیقه
            </span>
            {isManual ? (
              <button
                type="button"
                onClick={() => setMinutes(ctx.autoBilledMinutes)}
                className="text-xs text-brand hover:underline"
              >
                بازگشت به خودکار
              </button>
            ) : (
              <span className="text-xs text-success">مطابق قانون تعرفه</span>
            )}
          </div>
        </div>

        {/* Live breakdown */}
        <div className="bg-bg-subtle rounded-xl p-4 space-y-1.5 text-sm">
          {pricing.breakdown.map((b, i) => (
            <div key={i} className="flex justify-between text-fg-muted">
              <span>{b.label}</span>
              <span className="tabular-nums">
                {b.amount < 0
                  ? `- ${formatToman(-b.amount, { unit: false })}`
                  : formatToman(b.amount, { unit: false })}
              </span>
            </div>
          ))}
          {menuTotal > 0 && (
            <div className="flex justify-between text-fg-muted">
              <span>بوفه</span>
              <span className="tabular-nums">{formatToman(menuTotal, { unit: false })}</span>
            </div>
          )}
          {reservation?.code && <div className="flex justify-between text-fg-muted"><span>شماره رزرو</span><span dir="ltr">{reservation.code}</span></div>}
          {reservation && depositApplied > 0 && (
            <>
              <div className="border-t border-border pt-2 mt-1 flex justify-between"><span>هزینه نهایی</span><span>{formatToman(total)}</span></div>
              <div className="flex justify-between text-success"><span>بیعانه پرداخت‌شده{reservation.depositIsTest ? " (آزمایشی)" : ""}</span><span>− {formatToman(depositApplied)}</span></div>
            </>
          )}
          <div className="border-t border-border pt-2 mt-1 flex justify-between text-base">
            <span className="font-semibold">قابل دریافت:</span>
            <span className="font-bold text-brand">{formatToman(remaining)}</span>
          </div>
        </div>

        {/* Discount */}
        <div>
          <label className="label">تخفیف (تومان)</label>
          <div className="grid grid-cols-4 gap-2 mb-2">
            {[0, 10000, 20000, 50000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setDiscount(amt)}
                className={`btn ${discount === amt ? "bg-brand text-white" : "btn-secondary"}`}
              >
                {amt === 0 ? "بدون" : formatToman(amt, { unit: false })}
              </button>
            ))}
          </div>
          <input
            type="number"
            className="input"
            value={discount || ""}
            onChange={(e) => setDiscount(Math.max(0, +e.target.value || 0))}
            placeholder="مبلغ دلخواه"
          />
        </div>

        <div>
          <label className="label">یادداشت (اختیاری)</label>
          <textarea
            className="textarea"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {error && (
          <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{error}</div>
        )}

        <div className="flex gap-2">
          <button className="btn-secondary flex-1" onClick={onClose} disabled={pending}>
            انصراف
          </button>
          <button className="btn-success flex-[2]" onClick={submit} disabled={pending}>
            {pending ? "در حال پایان..." : "پایان و صدور فاکتور"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
