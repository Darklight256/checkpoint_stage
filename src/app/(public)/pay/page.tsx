import { lookupOrder } from "@/actions/public";
import { OrderLookupForm } from "@/components/public/OrderLookupForm";
import { PayButton } from "@/components/public/PayButton";
import { BankCardsList } from "@/components/BankCardsList";
import { formatToman, toPersianDigits } from "@/lib/format";
import { toJalaliDateTime } from "@/lib/jalali";
import { getSettings } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import Link from "next/link";

export const dynamic = "force-dynamic";

const STATUS: Record<string, { label: string; cls: string }> = {
  unpaid: { label: "پرداخت‌نشده", cls: "badge-danger" },
  partial: { label: "نیمه‌پرداخت", cls: "badge-warning" },
  paid: { label: "پرداخت‌شده", cls: "badge-success" },
  refunded: { label: "مسترد شده", cls: "badge-muted" },
};

export default async function PayPage(props: {
  searchParams: Promise<{ order?: string; pay?: string }>;
}) {
  const sp = await props.searchParams;
  const code = (sp.order ?? "").trim();
  const order = code ? await lookupOrder(code) : null;
  const settings = await getSettings();
  const cards =
    order && order.remaining > 0
      ? await prisma.bankCard.findMany({
          where: { active: true },
          orderBy: { sortOrder: "asc" },
          select: { id: true, cardNumber: true, holderName: true, bank: true },
        })
      : [];

  return (
    <div className="max-w-2xl mx-auto px-4 py-10">
      <Link href="/" className="text-sm text-fg-muted hover:text-brand">← صفحه اصلی</Link>
      <h1 className="text-2xl font-bold mt-3 mb-5">پرداخت سفارش</h1>

      {sp.pay === "success" && (
        <div className="bg-success/10 text-success rounded-xl px-4 py-3 mb-5 text-center font-medium">
          ✓ پرداخت با موفقیت انجام شد. ممنون از حضور شما 🎮
        </div>
      )}
      {sp.pay === "failed" && (
        <div className="bg-danger/10 text-danger rounded-xl px-4 py-3 mb-5 text-center font-medium">
          پرداخت ناموفق بود یا لغو شد. می‌توانید دوباره تلاش کنید.
        </div>
      )}

      <div className="card p-5 mb-5">
        <OrderLookupForm size="sm" />
      </div>

      {code && !order && (
        <div className="card p-8 text-center">
          <div className="text-4xl mb-2">🔍</div>
          <div className="font-semibold">سفارشی با کد «{code}» پیدا نشد</div>
          <p className="text-fg-muted text-sm mt-1">
            کد سفارش یا شماره فاکتور را بررسی کنید. در صورت نیاز با{" "}
            <a href={`tel:${settings.shopPhone}`} className="text-brand dir-ltr inline-block">
              {toPersianDigits(settings.shopPhone)}
            </a>{" "}
            تماس بگیرید.
          </p>
        </div>
      )}

      {order && (
        <div className="card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs text-fg-muted">شماره فاکتور</div>
              <div className="font-bold font-mono">{order.code}</div>
            </div>
            <span className={STATUS[order.status]?.cls ?? "badge-muted"}>
              {STATUS[order.status]?.label ?? order.status}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <Info label="دستگاه" value={order.device} />
            <Info label="تاریخ" value={toJalaliDateTime(order.createdAt)} />
          </div>

          <div className="bg-bg-subtle rounded-xl p-4 space-y-2">
            <Row label="مبلغ کل" value={formatToman(order.totalAmount)} />
            {order.depositApplied > 0 && <Row label="بیعانه رزرو" value={formatToman(order.depositApplied)} success />}
            {order.paidAmount > 0 && <Row label="پرداخت‌شده" value={formatToman(order.paidAmount)} success />}
            <div className="border-t border-border pt-2">
              <Row
                label={order.remaining > 0 ? "مبلغ قابل پرداخت" : "وضعیت"}
                value={order.remaining > 0 ? formatToman(order.remaining) : "تسویه کامل ✓"}
                big
              />
            </div>
          </div>

          {order.remaining > 0 ? (
            <>
              <PayButton invoiceId={order.id} amountLabel={formatToman(order.remaining)} />
              {cards.length > 0 && (
                <div className="pt-2">
                  <div className="flex items-center gap-2 my-2">
                    <div className="h-px bg-border flex-1" />
                    <span className="text-xs text-fg-muted">یا کارت‌به‌کارت</span>
                    <div className="h-px bg-border flex-1" />
                  </div>
                  <BankCardsList cards={cards} />
                  <p className="text-xs text-fg-subtle text-center mt-2">
                    مبلغ را به یکی از کارت‌های بالا واریز و رسید را برای اپراتور ارسال کنید.
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="bg-success/10 text-success rounded-xl px-4 py-3 text-center font-medium">
              این سفارش تسویه شده است. ممنون از حضور شما 🎮
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}

function Row({ label, value, success, big }: { label: string; value: string; success?: boolean; big?: boolean }) {
  return (
    <div className="flex justify-between items-center">
      <span className={`${big ? "font-semibold" : "text-fg-muted text-sm"}`}>{label}</span>
      <span className={`tabular-nums ${big ? "text-xl font-bold text-brand" : success ? "text-success font-medium" : "font-medium"}`}>
        {value}
      </span>
    </div>
  );
}
