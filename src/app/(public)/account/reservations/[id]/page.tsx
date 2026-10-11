import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomerPage } from "@/lib/customer-auth";
import { getCustomerReservation } from "@/lib/reservations";
import { getSettings } from "@/lib/settings";
import { TEST_PAYMENT, refundStatusLabel } from "@/lib/reservation-labels";
import { formatToman, toPersianDigits } from "@/lib/format";
import { CancelReservationButton } from "@/components/account/CancelReservationButton";
import { PayDepositButton } from "@/components/account/PayDepositButton";

export const dynamic = "force-dynamic";

const CANCELED_BY: Record<string, string> = { staff: "مجموعه", system: "سیستم" };
const ACTIVE = ["pending_payment", "confirmed", "pending", "started"];
const UPCOMING = ["pending_payment", "confirmed", "pending"];

export default async function ReservationDetail(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ just?: string }>;
}) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  const just = sp.just === "paid" || sp.just === "confirmed" ? sp.just : null;
  const c = await requireCustomerPage(`/account/reservations/${encodeURIComponent(id)}${just ? `?just=${just}` : ""}`);
  // Owner-scoped: someone else's id is indistinguishable from a missing one.
  const r = await getCustomerReservation(c.id, id);
  if (!r) notFound();
  const s = await getSettings();

  // ?just=… only says "you came from booking/payment"; the hero itself comes from real state.
  const hero = just ? r.hero : null;
  const lostIsTest = r.payments.some((p) => p.isTest && (p.status === "refund_pending" || p.status === "refunded"));
  const refund = refundStatusLabel(r.refundStatus);

  return (
    <div className="space-y-4">
      <Link href="/account/reservations" className="text-sm text-fg-muted hover:text-brand">← رزروهای من</Link>

      {hero === "confirmed" && (
        <div className="card p-6 text-center border-success/40 bg-success/10 animate-slide_up">
          <div className="text-4xl mb-2">🎉</div>
          <h2 className="text-xl font-bold text-success">رزرو شما ثبت شد ✓</h2>
          <p className="text-sm mt-2">{r.whenLabel}</p>
          {r.code && (
            <p className="text-sm text-fg-muted mt-1">
              کد رزرو <span className="font-mono font-bold text-fg">{r.code}</span> را هنگام ورود به اپراتور اعلام کنید.
            </p>
          )}
        </div>
      )}
      {hero === "lost" && (
        <div className="card p-5 border-warning/40 bg-warning/10 animate-slide_up">
          <p className="font-semibold">
            پرداخت انجام شد اما زمان رزرو از دست رفت؛ مبلغ {formatToman(r.lostRefundAmount)} عودت داده می‌شود.
          </p>
          {lostIsTest && <p className="text-xs text-warning mt-1">پرداخت آزمایشی بوده و مبلغ واقعی جابه‌جا نشده است.</p>}
        </div>
      )}

      {/* Summary */}
      <div className="card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs text-fg-muted">کد رزرو</div>
            <div className="text-lg font-bold font-mono">{r.code ?? "—"}</div>
          </div>
          <span className={r.statusBadge}>{r.statusLabel}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 mt-4 text-sm">
          <Info label="زمان" value={r.whenLabel} wide />
          <Info
            label="سیستم"
            value={`${r.platform ? `${r.platform.icon ?? ""} ${r.platform.shortName}، ` : ""}${r.device.name}`}
          />
          <Info label="بازی" value={r.game?.title ?? "—"} />
          <Info label="مدت" value={`${toPersianDigits(r.hours)} ساعت`} />
          <Info label="تعداد نفرات" value={`${toPersianDigits(r.players)} نفر`} />
          {r.status === "canceled" && (
            <Info
              label="لغو"
              value={
                r.canceledBy === "customer"
                  ? "توسط شما"
                  : `توسط ${CANCELED_BY[r.canceledBy ?? ""] ?? "مجموعه"}${r.cancelReason ? ` — ${r.cancelReason}` : ""}`
              }
              wide
            />
          )}
          <Info label="ثبت شده در" value={r.createdAtLabel} wide />
        </div>
      </div>

      {/* Pay */}
      {r.canPay && r.status === "pending_payment" && (
        <div className="card p-4 space-y-2">
          <Link href={`/reserve/checkout/${r.id}`} className="btn-primary w-full h-12 text-base">
            تکمیل پرداخت بیعانه
          </Link>
          {r.holdRemainingSec > 0 && (
            <p className="text-xs text-fg-muted text-center">
              این زمان تا حدود {toPersianDigits(Math.ceil(r.holdRemainingSec / 60))} دقیقه‌ی دیگر برای شما نگه داشته می‌شود.
            </p>
          )}
        </div>
      )}
      {r.canPay && r.status === "expired" && (
        <div className="card p-4 space-y-3">
          <p className="text-sm text-fg-muted">
            مهلت نگه‌داری این زمان تمام شد؛ در صورت آزاد بودن، با پرداخت بیعانه دوباره برای شما نگه داشته می‌شود.
          </p>
          <PayDepositButton id={r.id} label={`پرداخت بیعانه ${formatToman(r.depositAmount)}`} />
        </div>
      )}

      {/* Money */}
      <div className="card p-5 space-y-3">
        <h3 className="font-semibold">هزینه و بیعانه</h3>
        <div className="bg-bg-subtle rounded-xl p-4 space-y-2">
          <Row label="برآورد هزینه‌ی بازی" value={formatToman(r.estimatedAmount)} />
          {r.depositAmount > 0 && (
            <Row label={`بیعانه (${toPersianDigits(Math.round(r.depositPercent))}٪)`} value={formatToman(r.depositAmount)} />
          )}
          {r.forfeitedAmount > 0 && <Row label="سوخت‌شده" value={formatToman(r.forfeitedAmount)} tone="danger" />}
          {r.refundAmount > 0 && <Row label="مبلغ عودت" value={formatToman(r.refundAmount)} tone="success" />}
          {ACTIVE.includes(r.status) && (
            <div className="border-t border-border pt-2">
              <Row label="مانده قابل پرداخت در محل" value={formatToman(r.payAtVenue)} big />
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-fg-muted">وضعیت بیعانه:</span>
          <span className={r.depositBadge}>
            {r.depositStatus === "none" && r.depositAmount > 0 ? "پرداخت نشده" : r.depositLabel}
          </span>
          {r.depositIsTest && <span className={TEST_PAYMENT.badge}>{TEST_PAYMENT.label}</span>}
        </div>
        {ACTIVE.includes(r.status) && (
          <p className="text-xs text-fg-subtle">
            مبلغ نهایی بر اساس زمان واقعی بازی در محل محاسبه می‌شود
            {r.tariffName ? ` (تعرفه‌ی «${r.tariffName}»)` : ""}.
          </p>
        )}

        {r.refundAmount > 0 && (
          <div className="rounded-xl border border-border p-3 text-sm space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">عودت {formatToman(r.refundAmount)}</span>
              <span className={refund.badge}>{refund.label}</span>
            </div>
            {r.refundMethod && (
              <div className="text-fg-muted">
                مقصد: {r.refundMethodLabel}
                {r.refundDestinationMasked && <span className="dir-ltr inline-block mr-1 font-mono">{r.refundDestinationMasked}</span>}
              </div>
            )}
            {r.refundReference && (
              <div className="text-fg-muted">
                کد پیگیری: <span className="dir-ltr inline-block font-mono">{r.refundReference}</span>
              </div>
            )}
            {r.refundedAtLabel && <div className="text-fg-muted">انجام شده در {r.refundedAtLabel}</div>}
          </div>
        )}

        {r.breakdown.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-fg-muted hover:text-fg">جزئیات محاسبه‌ی برآورد</summary>
            <div className="mt-2 space-y-1">
              {r.breakdown.map((b, i) => (
                <div key={i} className="flex justify-between gap-2">
                  <span className="text-fg-muted">{toPersianDigits(b.label)}</span>
                  <span className="tabular-nums">{formatToman(b.amount)}</span>
                </div>
              ))}
            </div>
          </details>
        )}

        {r.payments.length > 0 && (
          <div>
            <div className="text-sm font-medium mb-2">تراکنش‌ها</div>
            <div className="rounded-xl border border-border divide-y divide-border">
              {r.payments.map((p) => (
                <div key={p.id} className="p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium tabular-nums">{formatToman(p.amount)}</span>
                    <span className="flex flex-wrap justify-end gap-1.5">
                      {p.isTest && <span className={TEST_PAYMENT.badge}>{TEST_PAYMENT.label}</span>}
                      <span className={p.statusBadge}>{p.statusLabel}</span>
                    </span>
                  </div>
                  <div className="text-xs text-fg-muted mt-1 space-y-0.5">
                    <div>{p.paidAtLabel ?? p.createdAtLabel}</div>
                    {p.refId && (
                      <div>
                        شماره پیگیری: <span className="dir-ltr inline-block font-mono">{p.refId}</span>
                      </div>
                    )}
                    {p.cardMask && (
                      <div>
                        کارت: <span className="dir-ltr inline-block font-mono">{p.cardMask}</span>
                      </div>
                    )}
                    {p.status === "failed" && p.failReason && <div className="text-danger">{p.failReason}</div>}
                    {p.refundedAtLabel && (
                      <div>
                        عودت در {p.refundedAtLabel}
                        {p.refundReference ? ` — ${p.refundReference}` : ""}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Instructions */}
      {UPCOMING.includes(r.status) && (
        <div className="card p-5 space-y-3 text-sm">
          <h3 className="font-semibold text-base">نکات مهم</h3>
          {s.reservationInstructions && (
            <p className="whitespace-pre-line leading-7 text-fg-muted">{s.reservationInstructions}</p>
          )}
          <p className="bg-bg-subtle rounded-xl px-3 py-2">{r.policy.text}</p>
          <div className="border-t border-border pt-3 space-y-1 text-fg-muted">
            {s.shopAddress && <div>آدرس: {s.shopAddress}</div>}
            {s.shopPhone && (
              <div>
                تلفن:{" "}
                <a href={`tel:${s.shopPhone}`} className="text-brand dir-ltr inline-block">{toPersianDigits(s.shopPhone)}</a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Cancel */}
      {r.canCancel ? (
        <CancelReservationButton id={r.id} code={r.code} isTest={r.depositIsTest} preview={r.cancelPreview} />
      ) : r.cancelBlockedReason ? (
        <div className="rounded-xl bg-bg-subtle px-4 py-3 text-sm text-fg-muted">{r.cancelBlockedReason}</div>
      ) : null}
    </div>
  );
}

function Info({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}

function Row({ label, value, tone, big }: { label: string; value: string; tone?: "danger" | "success"; big?: boolean }) {
  const color = tone === "danger" ? "text-danger" : tone === "success" ? "text-success" : "";
  return (
    <div className="flex justify-between items-center gap-2">
      <span className={big ? "font-semibold" : "text-fg-muted text-sm"}>{label}</span>
      <span className={`tabular-nums ${big ? "text-xl font-bold text-brand" : `font-medium ${color}`}`}>{value}</span>
    </div>
  );
}
