"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cancelMyReservation, startDepositPayment } from "@/actions/reservations";
import { Modal } from "@/components/Modal";
import { toPersianDigits } from "@/lib/format";

function loginAgain(router: ReturnType<typeof useRouter>) {
  router.push("/auth?next=" + encodeURIComponent(window.location.pathname + window.location.search));
}

// Hold countdown from the server's holdRemainingSec (no client parsing of
// server timestamps). At 0 paying still works — the server re-holds if free.
export function HoldCountdown({ seconds }: { seconds: number }) {
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    if (seconds <= 0) return;
    const end = Date.now() + seconds * 1000;
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((end - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [seconds]);

  if (left <= 0) {
    return (
      <div className="bg-warning/10 text-warning rounded-xl px-4 py-3 text-sm">
        زمان نگهداری تمام شد؛ در صورت آزاد بودن، دوباره برای شما نگه داشته می‌شود
      </div>
    );
  }
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return (
    <div className="bg-warning/10 text-warning rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3" role="timer">
      <span>این زمان تا پایان شمارش برای شما نگه داشته شده است</span>
      <span className="font-bold text-lg tabular-nums dir-ltr">{toPersianDigits(`${mm}:${ss}`)}</span>
    </div>
  );
}

// startDepositPayment → full-page redirect to the gateway. A lost slot shows
// the error with a link back to the wizard (same platform/game/date).
export function PayDepositButton({
  reservationId,
  label,
  disabled,
}: {
  reservationId: string;
  label: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<{ message: string; retryUrl?: string } | null>(null);

  function pay() {
    setError(null);
    start(async () => {
      const r = await startDepositPayment(reservationId);
      if (r.ok) {
        setLeaving(true);
        window.location.href = r.redirectUrl;
        return;
      }
      if (r.error === "UNAUTHORIZED") return loginAgain(router);
      setError({ message: r.error, retryUrl: r.retryUrl });
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <button onClick={pay} disabled={disabled || pending || leaving} className="btn-success w-full h-12 text-base">
        {pending || leaving ? "در حال انتقال به درگاه..." : label}
      </button>
      {error && (
        <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm text-center space-y-1">
          <div>{error.message}</div>
          {error.retryUrl && (
            <Link href={error.retryUrl} className="font-semibold underline underline-offset-4">
              انتخاب زمان دیگر
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

// Cancels an unpaid hold (no money moved) after a confirm dialog.
export function CancelHoldButton({
  reservationId,
  label,
  previewText,
}: {
  reservationId: string;
  label: string;
  previewText: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function cancel() {
    setError(null);
    start(async () => {
      const r = await cancelMyReservation(reservationId);
      if (r.ok) {
        router.push(`/account/reservations/${reservationId}`);
        return;
      }
      if (r.error === "UNAUTHORIZED") return loginAgain(router);
      setError(r.error);
    });
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-ghost w-full text-danger hover:text-danger">
        {label}
      </button>
      <Modal open={open} onClose={() => !pending && setOpen(false)} title="لغو رزرو" size="sm">
        <p className="text-sm text-fg-muted">{previewText}</p>
        <p className="text-sm text-fg-muted mt-1">ساعت‌های انتخابی آزاد می‌شوند و دیگر برای شما نگه داشته نمی‌شوند.</p>
        {error && <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm mt-3">{error}</div>}
        <div className="flex gap-2 mt-5">
          <button onClick={cancel} disabled={pending} className="btn-danger flex-1">
            {pending ? "در حال لغو..." : "بله، لغو شود"}
          </button>
          <button onClick={() => setOpen(false)} disabled={pending} className="btn-secondary flex-1">
            انصراف
          </button>
        </div>
      </Modal>
    </>
  );
}
