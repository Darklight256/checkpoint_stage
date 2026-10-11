import { notFound, redirect } from "next/navigation";
import { getSettings } from "@/lib/settings";
import { requireCustomerPage } from "@/lib/customer-auth";
import { getCustomerReservation } from "@/lib/reservations";
import { getReservationGateway } from "@/lib/reservation-gateway";
import { formatToman, toPersianDigits } from "@/lib/format";
import { ReserveSteps, reserveHref } from "@/components/reserve/ReserveSteps";
import { ReservationFacts } from "@/components/reserve/ReservationFacts";
import { CancelHoldButton, HoldCountdown, PayDepositButton } from "@/components/reserve/PaymentActions";

export const dynamic = "force-dynamic";

// The invoice (فاکتور) for an unpaid deposit — the wizard's "تأیید" step.
// Anything that can't be paid (confirmed, canceled, deposit 0, …) goes to the
// reservation page instead.
export default async function CheckoutPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const customer = await requireCustomerPage(`/reserve/checkout/${encodeURIComponent(id)}`);
  const v = await getCustomerReservation(customer.id, id);
  if (!v) notFound();
  if (!v.canPay) redirect(`/account/reservations/${v.id}`);

  const settings = await getSettings();
  const gateway = getReservationGateway(settings.reservationPaymentProvider);
  const back = reserveHref({ platform: v.platform?.id, game: v.game?.id, date: v.businessDate });

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
      <ReserveSteps current={4} hrefs={["/reserve", reserveHref({ platform: v.platform?.id }), back]} />

      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">فاکتور رزرو</h1>
        {v.code && <span className="badge-muted font-mono dir-ltr">{v.code}</span>}
      </div>

      <HoldCountdown seconds={v.holdRemainingSec} />

      <section className="card p-5">
        <ReservationFacts v={v} />
      </section>

      <section className="card p-5 space-y-4">
        <div className="space-y-2 text-sm">
          {v.breakdown.map((b, i) => (
            <div key={i} className="flex justify-between gap-3">
              <span className="text-fg-muted">{toPersianDigits(b.label)}</span>
              <span className="tabular-nums">{formatToman(b.amount)}</span>
            </div>
          ))}
          <div className="flex justify-between gap-3 border-t border-border pt-2 font-medium">
            <span>هزینه‌ی تخمینی بازی</span>
            <span className="tabular-nums">{formatToman(v.estimatedAmount)}</span>
          </div>
          {v.tariffName && <div className="text-xs text-fg-subtle">بر اساس تعرفه‌ی «{v.tariffName}»</div>}
        </div>

        <div className="bg-brand/10 rounded-xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-semibold">بیعانه</div>
            <div className="text-xs text-fg-muted">{toPersianDigits(v.depositPercent)}٪ هزینه‌ی تخمینی</div>
          </div>
          <div className="text-2xl font-extrabold text-brand tabular-nums whitespace-nowrap">{formatToman(v.depositAmount)}</div>
        </div>

        <div className="flex justify-between gap-3 text-sm">
          <span className="text-fg-muted">مانده‌ی قابل پرداخت در محل</span>
          <span className="font-medium tabular-nums">{formatToman(v.payAtVenue)}</span>
        </div>
        <p className="text-xs text-fg-subtle">هزینه‌ی نهایی بر اساس زمان واقعی بازی در محل محاسبه می‌شود.</p>
      </section>

      <section className="card p-5">
        <h2 className="font-semibold mb-2">شرایط رزرو</h2>
        <ul className="text-sm text-fg-muted space-y-1.5 list-disc pr-5">
          <li>{v.policy.text}</li>
          <li>در صورت عدم حضور، بیعانه سوخت می‌شود.</li>
        </ul>
      </section>

      {"error" in gateway ? (
        <div className="bg-danger/10 text-danger rounded-xl px-4 py-3 text-sm text-center">
          {gateway.error}. لطفاً بعداً تلاش کنید یا با مجموعه تماس بگیرید.
        </div>
      ) : (
        <>
          <PayDepositButton reservationId={v.id} label={`پرداخت بیعانه ${formatToman(v.depositAmount)}`} />
          {/* Only the test gateway exists today (§10.2). */}
          <div className="flex items-center justify-center gap-2 text-xs text-fg-muted">
            <span className="badge-warning">درگاه آزمایشی</span>
            <span>هیچ مبلغی از حساب شما کسر نمی‌شود</span>
          </div>
        </>
      )}
      {v.canCancel && <CancelHoldButton reservationId={v.id} label="انصراف و لغو رزرو" previewText={v.cancelPreview.text} />}
    </div>
  );
}
