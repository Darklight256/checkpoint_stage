import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { mockGatewayAllowed } from "@/lib/reservation-gateway";
import { formatToman } from "@/lib/format";

export const dynamic = "force-dynamic";

const OUTCOMES = [
  { outcome: "paid", label: "پرداخت موفق (شبیه‌سازی)", className: "btn-success" },
  { outcome: "failed", label: "پرداخت ناموفق (شبیه‌سازی)", className: "btn-danger" },
  { outcome: "canceled", label: "انصراف", className: "btn-ghost" },
];

// TEST bank page for reservation deposits (§5.4, §10.2). No card fields: each
// button is a plain form POST to the decide route, which records the simulated
// answer once and 303s to the callback.
export default async function MockGatewayPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  if (!mockGatewayAllowed()) return <Message title="درگاه آزمایشی غیرفعال است" />;
  const payment = await prisma.reservationPayment.findUnique({
    where: { token },
    include: { reservation: { select: { code: true } } },
  });
  if (!payment || payment.provider !== "mock") return <Message title="تراکنش پیدا نشد" />;
  const callback = `/reserve/callback?token=${encodeURIComponent(token)}`;
  if (payment.status !== "pending" || payment.gatewayState) {
    return (
      <Message title="این تراکنش قبلاً پردازش شده است">
        {/* Full navigation: the callback route answers with a redirect. */}
        <a href={callback} className="btn-primary">بازگشت به سایت</a>
      </Message>
    );
  }

  const { shopName } = await getSettings();
  const action = `/pay/mock/${encodeURIComponent(token)}/decide`;

  return (
    <div className="max-w-md mx-auto px-4 py-10">
      <div className="card overflow-hidden">
        <div className="bg-warning/15 text-warning px-5 py-3 text-sm font-semibold text-center">
          درگاه پرداخت آزمایشی — هیچ مبلغی کسر نمی‌شود
        </div>
        <div className="p-6 space-y-5">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-fg-muted">پذیرنده</dt>
              <dd className="font-medium">{shopName}</dd>
            </div>
            {payment.reservation.code && (
              <div className="flex justify-between gap-3">
                <dt className="text-fg-muted">شماره رزرو</dt>
                <dd className="font-mono dir-ltr">{payment.reservation.code}</dd>
              </div>
            )}
            <div className="flex justify-between items-center gap-3 border-t border-border pt-3">
              <dt className="font-semibold">مبلغ</dt>
              <dd className="text-2xl font-extrabold text-brand tabular-nums">{formatToman(payment.amount)}</dd>
            </div>
          </dl>

          <div className="space-y-2">
            {OUTCOMES.map((o) => (
              <form key={o.outcome} method="post" action={action}>
                <input type="hidden" name="outcome" value={o.outcome} />
                <button type="submit" className={`${o.className} w-full h-12`}>{o.label}</button>
              </form>
            ))}
          </div>
          <p className="text-xs text-fg-subtle text-center">
            این صفحه فقط برای آزمایش روند پرداخت است و هیچ اطلاعات کارتی دریافت نمی‌کند.
          </p>
        </div>
      </div>
    </div>
  );
}

function Message({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-md mx-auto px-4 py-16 text-center">
      <div className="card p-8 space-y-4">
        <div className="text-4xl">🧾</div>
        <h1 className="text-xl font-bold">{title}</h1>
        {children ?? <Link href="/account/reservations" className="btn-secondary">رزروهای من</Link>}
      </div>
    </div>
  );
}
