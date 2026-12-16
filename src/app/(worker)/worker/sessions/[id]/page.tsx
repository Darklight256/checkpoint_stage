import { prisma } from "@/lib/prisma";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { priceSession, buildEndContext } from "@/lib/session-pricing";
import { LiveTimer } from "@/components/LiveTimer";
import { PauseResumeButton } from "@/components/PauseResumeButton";
import { EndSessionButton } from "@/components/EndSessionButton";
import { CancelSessionButton } from "@/components/CancelSessionButton";
import { AddMenuOrder } from "@/components/AddMenuOrder";
import { PaymentForm } from "@/components/PaymentForm";
import { SendInvoiceSmsButton } from "@/components/SendInvoiceSmsButton";
import { formatToman } from "@/lib/format";
import { toJalaliTime } from "@/lib/jalali";
import { getSettings } from "@/lib/settings";
import { invoiceRemaining } from "@/lib/invoice-balance";

export const dynamic = "force-dynamic";

export default async function WorkerSession({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await prisma.session.findUnique({
    where: { id },
    include: {
      device: true,
      tariff: true,
      pauses: { orderBy: { pausedAt: "desc" } },
      players: { include: { customer: true } },
      orders: { include: { menuItem: true } },
      invoice: { include: { payments: { where: { status: "completed" }, orderBy: { paidAt: "desc" } } } },
      reservation: { select: { code: true, depositAmount: true, depositStatus: true, depositIsTest: true } },
    },
  });
  if (!session) notFound();
  if (session.status === "canceled") redirect("/worker");

  // ── Ended → collect view ──
  if (session.status === "ended" && session.invoice) {
    const settings = await getSettings();
    const cards = await prisma.bankCard.findMany({
      where: { active: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, cardNumber: true, holderName: true, bank: true },
    });
    const inv = session.invoice;
    const remaining = invoiceRemaining(inv);
    const players = session.players
      .map((p) =>
        p.customer
          ? { id: p.customer.id, fullName: p.customer.fullName, phone: p.customer.phone, walletBalance: p.customer.walletBalance }
          : null,
      )
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    const customerPhone = inv.customerPhone ?? players.find((p) => p.phone)?.phone ?? null;
    const smsMsg = `${settings.shopName}\nفاکتور ${inv.code}\nمبلغ: ${formatToman(inv.totalAmount)}${inv.depositApplied > 0 ? `\nبیعانه رزرو: ${formatToman(inv.depositApplied)}` : ""}\nقابل پرداخت: ${formatToman(remaining)}${
      remaining === 0 ? "\nپرداخت شد. ممنون از حضور شما." : ""
    }`;

    return (
      <div className="space-y-4">
        <Link href="/worker" className="text-sm text-fg-muted">← دستگاه‌ها</Link>

        <div className="card p-5 text-center">
          {inv.status === "paid" ? (
            <>
              <div className="inline-flex h-14 w-14 rounded-full bg-success/15 text-success items-center justify-center mb-2">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
              </div>
              <div className="text-lg font-bold text-success">تسویه شد</div>
            </>
          ) : (
            <div className="text-fg-muted text-sm">فاکتور {inv.code}</div>
          )}
          {session.reservation?.code && <div className="text-sm mt-1">شماره رزرو: <span dir="ltr">{session.reservation.code}</span></div>}
          <div className="mt-3 text-sm">هزینه نهایی: {formatToman(inv.totalAmount)}</div>
          {inv.depositApplied > 0 && <div className="text-sm text-success">بیعانه پرداخت‌شده{session.reservation?.depositIsTest ? " (آزمایشی)" : ""}: − {formatToman(inv.depositApplied)}</div>}
          {inv.paidAmount > 0 && <div className="text-sm text-success">پرداخت حضوری: − {formatToman(inv.paidAmount)}</div>}
          <div className="text-3xl font-bold text-brand mt-2">{formatToman(remaining, { unit: false })}</div>
          <div className="text-xs text-fg-muted">تومان قابل دریافت — {session.device.name}</div>
        </div>

        {inv.status !== "paid" && (
          <div className="card p-4">
            <h3 className="font-semibold mb-3">دریافت وجه</h3>
            <PaymentForm v2={process.env.CHECKPOINT_V2==="1"} invoiceId={inv.id} remaining={remaining} players={players} cards={cards} posEnabled={settings.pcposEnabled} />
          </div>
        )}

        <div className="flex gap-2">
          <SendInvoiceSmsButton invoiceId={inv.id} defaultPhone={customerPhone} defaultMessage={smsMsg} />
          <Link href="/worker" className="btn-primary flex-1">پایان و بازگشت</Link>
        </div>
      </div>
    );
  }

  // ── Active / paused → manage ──
  const menuItems = await prisma.menuItem.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } });
  const now = new Date();
  const openPause = session.pauses.find((p) => !p.resumedAt);
  const priceArgs = {
    startedAt: session.startedAt,
    status: session.status,
    numberOfPlayers: session.numberOfPlayers,
    manualMinutes: session.manualMinutes,
    pauses: session.pauses,
    deviceCategory: session.device.category,
    tariff: session.tariff,
    now,
  };
  const pricing = priceSession(priceArgs);
  const endCtx = buildEndContext(priceArgs);
  const menuTotal = session.orders.reduce((acc, o) => acc + o.totalPrice, 0);

  return (
    <div className="space-y-4">
      <Link href="/worker" className="text-sm text-fg-muted">← دستگاه‌ها</Link>

      <div className="flex items-center gap-3">
        <div className="h-11 w-11 rounded-xl flex items-center justify-center font-bold text-white shrink-0" style={{ background: session.device.color }}>
          {session.device.label}
        </div>
        <div>
          <div className="font-bold">{session.device.name}</div>
          <div className="text-xs text-fg-muted">شروع: {toJalaliTime(session.startedAt)}</div>
        </div>
      </div>

      {session.reservation && (
        <div className="card p-4 text-sm space-y-1">
          {session.reservation.code && <div>شماره رزرو: <span dir="ltr" className="font-semibold">{session.reservation.code}</span></div>}
          {session.reservation.depositStatus === "applied" && session.reservation.depositAmount > 0 && (
            <div className="text-success">بیعانه پرداخت‌شده{session.reservation.depositIsTest ? " (آزمایشی)" : ""}: {formatToman(session.reservation.depositAmount)} — از فاکتور پایان سشن کسر می‌شود.</div>
          )}
        </div>
      )}

      <div className="card p-5">
        <div className="grid grid-cols-2 gap-4">
          <div className="text-center">
            <div className="text-xs text-fg-muted mb-1">زمان بازی</div>
            <LiveTimer
              startedAt={session.startedAt}
              pausedMs={pricing.pausedMinutes * 60000}
              isPaused={session.status === "paused"}
              pausedAt={openPause?.pausedAt ?? null}
              className="text-3xl font-bold"
            />
            {session.status === "paused" && <div className="mt-1 text-warning text-xs font-medium">⏸ متوقف</div>}
          </div>
          <div className="text-center border-r border-border">
            <div className="text-xs text-fg-muted mb-1">مبلغ تقریبی</div>
            <div className="text-3xl font-bold text-brand tabular-nums">{formatToman(pricing.total + menuTotal, { unit: false })}</div>
            <div className="text-xs text-fg-muted">تومان</div>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-border space-y-1 text-sm">
          {pricing.breakdown.map((b, i) => (
            <div key={i} className="flex justify-between text-fg-muted">
              <span>{b.label}</span>
              <span className="tabular-nums">
                {b.amount < 0 ? `- ${formatToman(-b.amount, { unit: false })}` : formatToman(b.amount, { unit: false })}
              </span>
            </div>
          ))}
          {menuTotal > 0 && (
            <div className="flex justify-between text-fg-muted">
              <span>بوفه</span>
              <span className="tabular-nums">{formatToman(menuTotal, { unit: false })}</span>
            </div>
          )}
        </div>
      </div>

      {/* Players */}
      <div className="card p-4">
        <div className="text-sm font-semibold mb-2">بازیکنان ({session.numberOfPlayers})</div>
        <div className="flex flex-wrap gap-1.5">
          {session.players.length === 0 ? (
            <span className="text-sm text-fg-muted">بدون مشتری</span>
          ) : (
            session.players.map((p) => (
              <span key={p.id} className="badge-muted">{p.customer?.fullName ?? p.displayName}</span>
            ))
          )}
        </div>
      </div>

      <AddMenuOrder sessionId={session.id} menuItems={menuItems} orders={session.orders} />

      {/* Actions */}
      <div className="grid grid-cols-2 gap-2">
        <PauseResumeButton
          id={session.id}
          status={session.status}
          className={`${session.status === "paused" ? "btn-success" : "btn-secondary"} w-full h-12`}
        />
        <CancelSessionButton id={session.id} backHref="/worker" className="btn-danger w-full h-12" />
      </div>
      <EndSessionButton
        sessionId={session.id}
        ctx={endCtx}
        menuTotal={menuTotal}
        reservation={session.reservation?.depositStatus === "applied" ? session.reservation : null}
        redirectKind="session"
        redirectBase="/worker/sessions"
        label="پایان و دریافت وجه"
        className="btn-success w-full h-12 text-base"
      />
    </div>
  );
}
