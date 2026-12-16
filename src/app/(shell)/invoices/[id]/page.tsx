import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import { formatToman } from "@/lib/format";
import { toJalaliDateTime, toJalaliFriendly } from "@/lib/jalali";
import { PaymentForm } from "@/components/PaymentForm";
import { SplitSuggestion } from "@/components/SplitSuggestion";
import { PrintButton } from "@/components/PrintButton";
import { SendInvoiceSmsButton } from "@/components/SendInvoiceSmsButton";
import { getSettings } from "@/lib/settings";
import Link from "next/link";
import { invoiceRemaining } from "@/lib/invoice-balance";

export const dynamic = "force-dynamic";

export default async function InvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [invoice, settings, cards] = await Promise.all([
    prisma.invoice.findUnique({
      where: { id },
      include: {
        session: {
          include: {
            device: true,
            tariff: true,
            players: { include: { customer: true } },
            orders: { include: { menuItem: true } },
            reservation: { select: { code: true, depositIsTest: true } },
          },
        },
        payments: {
          where: { status: "completed" },
          orderBy: { paidAt: "desc" },
        },
      },
    }),
    getSettings(),
    prisma.bankCard.findMany({
      where: { active: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, cardNumber: true, holderName: true, bank: true },
    }),
  ]);

  if (!invoice) notFound();

  const breakdown = JSON.parse(invoice.itemsJson || "{}");
  const remaining = invoiceRemaining(invoice);

  const players = invoice.session.players
    .map((p) => p.customer ? {
      id: p.customer.id,
      fullName: p.customer.fullName,
      phone: p.customer.phone,
      walletBalance: p.customer.walletBalance,
    } : null)
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const splitPeople = invoice.session.players.map((p, i) => ({
    id: p.customerId ?? `walk-${i}`,
    name: p.customer?.fullName ?? p.displayName ?? `بازیکن ${i + 1}`,
  }));

  const customerPhone =
    invoice.customerPhone ??
    invoice.session.players.find((p) => p.customer?.phone)?.customer?.phone ??
    null;

  const smsMessage = buildInvoiceSmsTemplate({
    shopName: settings.shopName,
    customerName: invoice.customerName ?? "مشتری گرامی",
    invoiceCode: invoice.code,
    deviceName: invoice.session.device.name,
    totalAmount: invoice.totalAmount,
    paidAmount: invoice.paidAmount,
    depositApplied: invoice.depositApplied,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <div>
          <h1 className="text-2xl font-bold">فاکتور {invoice.code}</h1>
          <div className="text-sm text-fg-muted">
            {toJalaliDateTime(invoice.createdAt)}
          </div>
        </div>
        <div className="flex gap-2">
          <Link href="/panel" className="btn-secondary text-sm">بازگشت</Link>
          <SendInvoiceSmsButton
            invoiceId={invoice.id}
            defaultPhone={customerPhone}
            defaultMessage={smsMessage}
          />
          <PrintButton />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Invoice */}
        <div className="lg:col-span-2 card p-6">
          {/* Print header */}
          <div className="text-center mb-6 print-only">
            <h1 className="text-xl font-bold">{settings.shopName}</h1>
            {settings.shopPhone && <p className="text-sm">{settings.shopPhone}</p>}
            {settings.shopAddress && <p className="text-xs">{settings.shopAddress}</p>}
            <div className="border-t border-border my-2" />
            <div className="text-lg font-bold">فاکتور فروش</div>
          </div>

          <div className="grid grid-cols-2 gap-4 mb-6 text-sm">
            <div>
              <div className="text-fg-muted">شماره فاکتور:</div>
              <div className="font-bold">{invoice.code}</div>
            </div>
            <div>
              <div className="text-fg-muted">تاریخ:</div>
              <div className="font-medium">{toJalaliFriendly(invoice.createdAt)}</div>
            </div>
            {invoice.session.reservation?.code && <div><div className="text-fg-muted">شماره رزرو:</div><div className="font-medium" dir="ltr">{invoice.session.reservation.code}</div></div>}
            <div>
              <div className="text-fg-muted">دستگاه:</div>
              <div className="font-medium">{invoice.session.device.name}</div>
            </div>
            <div>
              <div className="text-fg-muted">مشتری:</div>
              <div className="font-medium">
                {invoice.customerName ?? "—"}
                {invoice.customerPhone && (
                  <span className="text-xs text-fg-muted block">{invoice.customerPhone}</span>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-border pt-4">
            <h3 className="font-semibold mb-2">جزئیات هزینه</h3>
            <div className="space-y-1.5 text-sm">
              {(breakdown.breakdown ?? []).map((b: { label: string; amount: number }, i: number) => (
                <div key={i} className="flex justify-between py-1">
                  <span className={b.amount < 0 ? "text-success" : ""}>{b.label}</span>
                  <span className="tabular-nums font-medium">
                    {b.amount < 0
                      ? `- ${formatToman(-b.amount, { unit: false })}`
                      : formatToman(b.amount, { unit: false })}
                  </span>
                </div>
              ))}
            </div>

            {invoice.session.orders.length > 0 && (
              <>
                <div className="font-semibold mt-4 mb-2">بوفه</div>
                <div className="space-y-1.5 text-sm">
                  {invoice.session.orders.map((o) => (
                    <div key={o.id} className="flex justify-between">
                      <span>
                        {o.menuItem.name} × {o.quantity}
                      </span>
                      <span className="tabular-nums">
                        {formatToman(o.totalPrice, { unit: false })}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="border-t border-border mt-4 pt-3 flex justify-between text-lg">
              <span className="font-semibold">مجموع:</span>
              <span className="font-bold text-brand">{formatToman(invoice.totalAmount)}</span>
            </div>
            <div className="flex justify-between text-sm mt-1">
              <span className="text-fg-muted">پرداخت حضوری:</span>
              <span className="text-success font-medium">
                {formatToman(invoice.paidAmount)}
              </span>
            </div>
            {invoice.depositApplied > 0 && <div className="flex justify-between text-sm mt-1"><span className="text-fg-muted">بیعانه رزرو{invoice.session.reservation?.depositIsTest ? " (آزمایشی)" : ""}:</span><span className="text-success font-medium">{formatToman(invoice.depositApplied)}</span></div>}
            {remaining > 0 && (
              <div className="flex justify-between text-sm mt-1">
                <span className="text-fg-muted">باقی‌مانده:</span>
                <span className="text-danger font-bold">{formatToman(remaining)}</span>
              </div>
            )}
          </div>

          {/* Payment history */}
          {invoice.payments.length > 0 && (
            <div className="border-t border-border mt-6 pt-4 no-print">
              <h3 className="font-semibold mb-2">تاریخچه پرداخت‌ها</h3>
              <div className="space-y-1.5 text-sm">
                {invoice.payments.map((p) => (
                  <div key={p.id} className="border-b border-border/50 pb-2 last:border-0">
                    <div className="flex justify-between">
                      <span>
                        {METHOD_NAMES[p.method] ?? p.method}
                        {p.offline && <span className="badge-warning text-[10px] mr-2">آفلاین</span>}
                        {p.reference && (
                          <span className="text-xs text-fg-muted mr-2">#{p.reference}</span>
                        )}
                        <span className="text-xs text-fg-muted block">
                          {toJalaliDateTime(p.paidAt)}
                        </span>
                      </span>
                      <span className="font-medium tabular-nums">
                        {formatToman(p.amount)}
                      </span>
                    </div>
                    {p.notes && (
                      <div className="text-xs text-fg-muted mt-1">یادداشت: {p.notes}</div>
                    )}
                    {p.proofImage && (
                      <a href={p.proofImage} target="_blank" rel="noopener" className="inline-block mt-1.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.proofImage} alt="رسید پرداخت" className="h-20 rounded-lg border border-border" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Payment side */}
        <div className="space-y-4 no-print">
          {invoice.status === "paid" ? (
            <div className="card p-6 text-center">
              <div className="inline-flex h-12 w-12 rounded-full bg-success/15 text-success items-center justify-center mb-2">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <div className="font-bold text-lg text-success">پرداخت کامل شد</div>
              <div className="text-sm text-fg-muted mt-1">
                {formatToman(invoice.paidAmount + invoice.depositApplied)}
              </div>
            </div>
          ) : (
            <div className="card p-5">
              <h3 className="font-semibold mb-3">ثبت پرداخت</h3>
              <PaymentForm v2={process.env.CHECKPOINT_V2==="1"}
                invoiceId={invoice.id}
                remaining={remaining}
                players={players}
                cards={cards}
                posEnabled={settings.pcposEnabled}
              />
            </div>
          )}

          {invoice.status !== "paid" && splitPeople.length > 1 && (
            <SplitSuggestion total={remaining} people={splitPeople} />
          )}
        </div>
      </div>
    </div>
  );
}

const METHOD_NAMES: Record<string, string> = {
  cash: "نقدی",
  transfer: "کارت‌به‌کارت",
  card: "کارتخوان",
  online: "آنلاین",
  wallet: "کیف پول",
};

function buildInvoiceSmsTemplate(opts: {
  shopName: string;
  customerName: string;
  invoiceCode: string;
  deviceName: string;
  totalAmount: number;
  paidAmount: number;
  depositApplied: number;
}): string {
  const remaining = Math.max(0, opts.totalAmount - opts.depositApplied - opts.paidAmount);
  const fmt = (n: number) =>
    new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 0 }).format(Math.round(n));
  let body =
    `${opts.shopName}\n` +
    `${opts.customerName} عزیز،\n` +
    `فاکتور ${opts.invoiceCode}\n` +
    `${opts.deviceName}\n` +
    `مبلغ: ${fmt(opts.totalAmount)} تومان`;
  if (remaining === 0) {
    body += `\nپرداخت کامل شد. ممنون از حضور شما.`;
  } else if (opts.paidAmount + opts.depositApplied > 0) {
    body += `\nبیعانه: ${fmt(opts.depositApplied)}\nپرداختی حضوری: ${fmt(opts.paidAmount)}\nباقی‌مانده: ${fmt(remaining)}`;
  }
  return body;
}
