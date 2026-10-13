"use client";

// Per-reservation floor actions (check-in, no-show, cancel, refund done), each
// behind a confirmation Modal. Used on /reservations and the /worker home card.

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "../Modal";
import { cn } from "@/lib/cn";
import { formatToman, toPersianDigits } from "@/lib/format";
import {
  checkInReservation,
  markNoShow,
  cancelReservationByStaff,
  markRefundCompleted,
  markPaymentRefunded,
} from "@/actions/staff-reservations";
import type { StaffReservationRow, StaffPaymentRefundRow } from "@/lib/reservations";

type Action = "checkin" | "noshow" | "cancel" | "refund";

export function actionError(e: string): string {
  if (e === "UNAUTHORIZED") return "نشست شما منقضی شده است؛ دوباره وارد شوید.";
  if (e === "FORBIDDEN") return "اجازه‌ی انجام این کار را ندارید.";
  return e;
}

export function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{actionError(error)}</div>;
}

interface Props {
  row: StaffReservationRow;
  // "/sessions" (shell) or "/worker/sessions" for the check-in result link.
  sessionBasePath?: string;
  // Go straight to the started session instead of showing a link (worker home,
  // where the row leaves the list as soon as the action revalidates).
  openSessionOnCheckIn?: boolean;
  actions?: Action[];
  size?: "sm" | "lg";
}

export function ReservationActions({
  row,
  sessionBasePath = "/sessions",
  openSessionOnCheckIn = false,
  actions = ["checkin", "noshow", "cancel", "refund"],
  size = "sm",
}: Props) {
  const [open, setOpen] = useState<Action | null>(null);
  const can: Record<Action, boolean> = {
    checkin: row.canCheckIn,
    noshow: row.canNoShow,
    cancel: row.canCancel,
    refund: row.canMarkRefund,
  };
  const shown = actions.filter((a) => can[a]);
  // An open dialog stays mounted even if a refresh removes its button.
  if (shown.length === 0 && !open) return null;
  const btn = size === "lg" ? "h-11 text-sm" : "text-xs px-3 py-1.5";

  return (
    <>
      <div className={cn("flex flex-wrap gap-1.5", shown.length === 0 && "hidden")}>
        {shown.includes("checkin") && (
          <button onClick={() => setOpen("checkin")} className={cn("btn-success", btn)}>
            ورود مشتری
          </button>
        )}
        {shown.includes("refund") && (
          <button onClick={() => setOpen("refund")} className={cn("btn-primary", btn)}>
            ثبت عودت
          </button>
        )}
        {shown.includes("noshow") && (
          <button onClick={() => setOpen("noshow")} className={cn("btn-secondary", btn)}>
            عدم حضور
          </button>
        )}
        {shown.includes("cancel") && (
          <button onClick={() => setOpen("cancel")} className={cn("btn-ghost text-danger", btn)}>
            {row.source === "block" ? "آزاد کردن" : "لغو"}
          </button>
        )}
      </div>

      {open === "checkin" && (
        <CheckInDialog
          row={row}
          sessionBasePath={sessionBasePath}
          openSession={openSessionOnCheckIn}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "noshow" && <NoShowDialog row={row} onClose={() => setOpen(null)} />}
      {open === "cancel" && <CancelDialog row={row} onClose={() => setOpen(null)} />}
      {open === "refund" && (
        <RefundDialog
          title="ثبت عودت بیعانه"
          amount={row.refundAmount}
          who={row.customerName}
          phone={row.customerPhone}
          method={row.refundMethodLabel}
          destination={row.refundDestination}
          submit={(ref) => markRefundCompleted(row.id, ref)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

// Payment-level refund (duplicate / late payment) from the "نیازمند عودت" list.
export function PaymentRefundButton({ p }: { p: StaffPaymentRefundRow }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-primary text-xs px-3 py-1.5">
        ثبت عودت
      </button>
      {open && (
        <RefundDialog
          title="ثبت عودت پرداخت"
          amount={p.amount}
          who={p.customerName}
          phone={p.customerPhone}
          method={null}
          destination={null}
          submit={(ref) => markPaymentRefunded(p.id, ref)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function summary(row: StaffReservationRow): string {
  return [row.customerName, row.device.name, row.timeRangeLabel].filter(Boolean).join("، ");
}

function DialogButtons({
  onClose,
  pending,
  confirmLabel,
  confirmClass,
  onConfirm,
}: {
  onClose: () => void;
  pending: boolean;
  confirmLabel: string;
  confirmClass: string;
  onConfirm: () => void;
}) {
  return (
    <div className="flex gap-2 pt-2">
      <button className="btn-secondary flex-1" onClick={onClose} disabled={pending}>
        انصراف
      </button>
      <button className={cn(confirmClass, "flex-[2]")} onClick={onConfirm} disabled={pending}>
        {pending ? "..." : confirmLabel}
      </button>
    </div>
  );
}

function CheckInDialog({
  row,
  sessionBasePath,
  openSession,
  onClose,
}: {
  row: StaffReservationRow;
  sessionBasePath: string;
  openSession: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [withSession, setWithSession] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const applies = row.depositAmount > 0 && (row.depositStatus === "paid" || row.depositStatus === "forfeited");

  function submit() {
    setError(null);
    start(async () => {
      const r = await checkInReservation(row.id, { startSession: withSession });
      if (!r.ok) return setError(r.error);
      if (r.sessionId && openSession) {
        router.push(`${sessionBasePath}/${r.sessionId}`);
      } else if (r.sessionId) {
        // The row stays on /reservations (now "started"); keep the link view open.
        setSessionId(r.sessionId);
      } else {
        router.refresh();
        onClose();
      }
    });
  }

  if (sessionId) {
    const close = () => {
      router.refresh();
      onClose();
    };
    return (
      <Modal open onClose={close} title="ورود ثبت شد" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-fg-muted">
            ✓ ورود مشتری ثبت شد و سشن روی «{row.device.name}» شروع شد.
          </p>
          {row.code && <p className="text-sm">شماره رزرو: <span dir="ltr" className="font-semibold">{row.code}</span></p>}
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" onClick={close}>بستن</button>
            <Link href={`${sessionBasePath}/${sessionId}`} className="btn-primary flex-[2]">
              مدیریت سشن
            </Link>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={onClose} title="ورود مشتری" description={summary(row)} size="sm">
      <div className="space-y-3">
        {row.code && <div className="rounded-xl bg-bg-subtle px-3 py-2 text-sm font-semibold">شماره رزرو: <span dir="ltr">{row.code}</span></div>}
        {row.status === "no_show" && (
          <div className="bg-warning/10 text-warning rounded-xl px-3 py-2 text-sm">
            این رزرو «عدم حضور» ثبت شده بود؛ با ثبت ورود، بازگردانده می‌شود.
          </div>
        )}
        <label className="flex items-center gap-2 cursor-pointer text-sm">
          <input
            type="checkbox"
            checked={withSession}
            onChange={(e) => setWithSession(e.target.checked)}
            className="h-4 w-4"
          />
          شروع سشن روی «{row.device.name}» ({toPersianDigits(row.players)} نفر)
        </label>
        {applies && (
          <p className="text-sm text-fg-muted">
            {withSession
              ? `بیعانه ${formatToman(row.depositAmount)} هنگام پایان سشن از مبلغ قابل دریافت کسر می‌شود${row.depositIsTest ? " (پرداخت آزمایشی)" : ""}.`
              : row.depositIsTest
                ? "بیعانه‌ی این رزرو آزمایشی است و به کیف پول منتقل نمی‌شود."
                : `بیعانه (${formatToman(row.depositAmount)}) به کیف پول مشتری منتقل می‌شود.`}
          </p>
        )}
        <ErrorBox error={error} />
        <DialogButtons
          onClose={onClose}
          pending={pending}
          confirmLabel="ثبت ورود"
          confirmClass="btn-success"
          onConfirm={submit}
        />
      </div>
    </Modal>
  );
}

function NoShowDialog({ row, onClose }: { row: StaffReservationRow; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const forfeits = row.depositStatus === "paid" && row.depositAmount > 0;

  function submit() {
    setError(null);
    start(async () => {
      const r = await markNoShow(row.id);
      if (!r.ok) return setError(r.error);
      router.refresh();
      onClose();
    });
  }

  return (
    <Modal open onClose={onClose} title="ثبت عدم حضور" description={summary(row)} size="sm">
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">
          وضعیت رزرو «عدم حضور» می‌شود و ساعت‌های باقی‌مانده دوباره قابل رزرو می‌شوند.
          {forfeits &&
            (row.depositIsTest
              ? " بیعانه‌ی آزمایشی سوخت ثبت می‌شود."
              : ` بیعانه (${formatToman(row.depositAmount)}) سوخت می‌شود.`)}
        </p>
        <ErrorBox error={error} />
        <DialogButtons
          onClose={onClose}
          pending={pending}
          confirmLabel="ثبت عدم حضور"
          confirmClass="btn-danger"
          onConfirm={submit}
        />
      </div>
    </Modal>
  );
}

function CancelDialog({ row, onClose }: { row: StaffReservationRow; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<"wallet" | "card">(row.customer ? "wallet" : "card");
  const [destination, setDestination] = useState("");
  const block = row.source === "block";
  const testRefund = row.depositIsTest && row.depositStatus === "paid" && row.status !== "pending_payment";

  function submit() {
    setError(null);
    start(async () => {
      const r = await cancelReservationByStaff(row.id, {
        reason: reason.trim() || undefined,
        ...(row.cancelNeedsRefundMethod
          ? { refundMethod: method, refundDestination: method === "card" ? destination.trim() || undefined : undefined }
          : {}),
      });
      if (!r.ok) return setError(r.error);
      router.refresh();
      onClose();
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={block ? "آزاد کردن زمان مسدود" : "لغو رزرو"}
      description={summary(row)}
      size="sm"
    >
      <div className="space-y-3">
        {block ? (
          <p className="text-sm text-fg-muted">ساعت‌های مسدودشده دوباره قابل رزرو می‌شوند.</p>
        ) : (
          <>
            {row.status === "pending_payment" && (
              <p className="text-sm text-fg-muted">بیعانه‌ی این رزرو هنوز پرداخت نشده است؛ فقط لغو می‌شود.</p>
            )}
            {testRefund && (
              <p className="text-sm text-fg-muted">
                بیعانه‌ی این رزرو آزمایشی است؛ عودت فقط ثبت می‌شود و مبلغی جابه‌جا نمی‌شود.
              </p>
            )}
            {row.cancelNeedsRefundMethod && (
              <div className="space-y-2">
                <p className="text-sm">
                  کل بیعانه (<span className="font-semibold">{formatToman(row.depositAmount)}</span>) به مشتری عودت داده
                  می‌شود.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "wallet" as const, label: "کیف پول (فوری)", disabled: !row.customer },
                    { id: "card" as const, label: "واریز به کارت / شبا", disabled: false },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={m.disabled}
                      onClick={() => setMethod(m.id)}
                      className={cn("btn text-xs", method === m.id ? "bg-brand text-white" : "btn-secondary")}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {method === "card" && (
                  <div>
                    <input
                      className="input dir-ltr text-left font-mono"
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                      placeholder="6037… / IR…"
                      inputMode="text"
                      autoComplete="off"
                    />
                    <p className="text-xs text-fg-subtle mt-1">
                      اختیاری — شماره کارت ۱۶ رقمی یا شبا. عودت در فهرست «نیازمند عودت» می‌ماند تا واریز را ثبت کنید.
                    </p>
                  </div>
                )}
              </div>
            )}
            <div>
              <label className="label">دلیل لغو (اختیاری)</label>
              <input
                className="input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="مثلاً: خرابی دستگاه"
                maxLength={300}
              />
            </div>
          </>
        )}
        <ErrorBox error={error} />
        <DialogButtons
          onClose={onClose}
          pending={pending}
          confirmLabel={block ? "آزاد کردن" : "لغو رزرو"}
          confirmClass="btn-danger"
          onConfirm={submit}
        />
      </div>
    </Modal>
  );
}

function RefundDialog({
  title,
  amount,
  who,
  phone,
  method,
  destination,
  submit: send,
  onClose,
}: {
  title: string;
  amount: number;
  who: string | null;
  phone: string | null;
  method: string | null;
  destination: string | null;
  submit: (reference: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState("");

  function submit() {
    setError(null);
    start(async () => {
      const r = await send(reference.trim());
      if (!r.ok) return setError(r.error);
      router.refresh();
      onClose();
    });
  }

  return (
    <Modal open onClose={onClose} title={title} size="sm">
      <div className="space-y-3">
        <div className="bg-bg-subtle rounded-xl p-3 text-sm space-y-1.5">
          <Line label="مبلغ" value={<span className="font-bold">{formatToman(amount)}</span>} />
          {who && <Line label="مشتری" value={who} />}
          {phone && <Line label="موبایل" value={<span className="dir-ltr">{phone}</span>} />}
          {method && <Line label="روش" value={method} />}
          {destination && (
            <Line label="مقصد" value={<span className="dir-ltr font-mono select-all">{destination}</span>} />
          )}
        </div>
        <div>
          <label className="label">شماره پیگیری واریز</label>
          <input
            className="input dir-ltr text-left"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            maxLength={100}
            autoComplete="off"
          />
        </div>
        <ErrorBox error={error} />
        <DialogButtons
          onClose={onClose}
          pending={pending}
          confirmLabel="عودت انجام شد"
          confirmClass="btn-success"
          onConfirm={submit}
        />
      </div>
    </Modal>
  );
}

function Line({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-fg-muted">{label}</span>
      <span className="text-left">{value}</span>
    </div>
  );
}
