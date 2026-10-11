import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireCustomerPage } from "@/lib/customer-auth";
import { getCustomerReservation } from "@/lib/reservations";
import { formatToman } from "@/lib/format";
import { reserveHref } from "@/components/reserve/ReserveSteps";
import { ReservationFacts } from "@/components/reserve/ReservationFacts";
import { CancelHoldButton, HoldCountdown, PayDepositButton } from "@/components/reserve/PaymentActions";

export const dynamic = "force-dynamic";

// Deposit payment failed / canceled at the bank, or (?check=1) the bank could
// not be reached and the payment is still being verified (§10.8, §10.11).
export default async function PaymentFailedPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ check?: string }>;
}) {
  const { id } = await props.params;
  const checking = (await props.searchParams).check === "1";
  const customer = await requireCustomerPage(`/reserve/failed/${encodeURIComponent(id)}${checking ? "?check=1" : ""}`);
  const v = await getCustomerReservation(customer.id, id);
  if (!v) notFound();
  // Paid meanwhile, canceled, … → the reservation page tells the real state.
  if (v.status !== "pending_payment" && v.status !== "expired") redirect(`/account/reservations/${v.id}`);

  const failReason = v.payments.find((p) => p.status === "failed")?.failReason;
  const lastFail = failReason && failReason !== "پرداخت ناموفق بود" ? failReason : null;
  const otherTime = reserveHref({ platform: v.platform?.id, game: v.game?.id, date: v.businessDate });

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-4">
      <div className="card p-6 text-center">
        <div
          className={`inline-flex h-14 w-14 rounded-2xl items-center justify-center mb-3 ${checking ? "bg-warning/15 text-warning" : "bg-danger/15 text-danger"}`}
        >
          {checking ? (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
            </svg>
          ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" />
            </svg>
          )}
        </div>
        <h1 className="text-2xl font-bold">{checking ? "پرداخت در حال بررسی است" : "پرداخت ناموفق بود"}</h1>
        <p className="text-fg-muted text-sm mt-2">
          {checking
            ? "پاسخ بانک هنوز به ما نرسیده است. اگر مبلغی از حساب شما کسر شده، چند لحظه بعد دوباره بررسی کنید."
            : (lastFail ? `${lastFail}. ` : "") +
              "اگر مبلغی از حساب شما کسر شده باشد، حداکثر تا ۷۲ ساعت توسط بانک به حسابتان برمی‌گردد."}
        </p>
        {checking && v.latestPendingToken && (
          // Full navigation: the callback route answers with a redirect.
          <a href={`/reserve/callback?token=${encodeURIComponent(v.latestPendingToken)}`} className="btn-primary mt-4">
            بررسی مجدد
          </a>
        )}
      </div>

      {v.status === "pending_payment" && <HoldCountdown seconds={v.holdRemainingSec} />}

      <section className="card p-5 space-y-4">
        <ReservationFacts v={v} />
        <div className="flex justify-between gap-3 border-t border-border pt-3">
          <span className="font-semibold">بیعانه</span>
          <span className="font-bold text-brand tabular-nums">{formatToman(v.depositAmount)}</span>
        </div>
      </section>

      {v.canPay ? (
        <PayDepositButton reservationId={v.id} label="تلاش دوباره" />
      ) : (
        <div className="bg-warning/10 text-warning rounded-xl px-4 py-3 text-sm text-center">
          مهلت پرداخت این رزرو به پایان رسیده است؛ لطفاً دوباره زمان انتخاب کنید.
        </div>
      )}
      <Link href={otherTime} className="btn-secondary w-full">انتخاب زمان دیگر</Link>
      {v.canCancel && <CancelHoldButton reservationId={v.id} label="لغو رزرو" previewText={v.cancelPreview.text} />}
    </div>
  );
}
