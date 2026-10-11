"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelMyReservation } from "@/actions/reservations";
import { formatToman } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Modal } from "@/components/Modal";

interface Props {
  id: string;
  code: string | null;
  isTest: boolean;
  // ReservationView.cancelPreview (split from the policy SNAPSHOT, computed on the server)
  preview: { forfeitAmount: number; refundAmount: number; needsRefundMethod: boolean; text: string };
}

// "لغو رزرو" → Modal that previews forfeit/refund before confirming; for a real
// refund it asks where the money goes (wallet now, or card/شبا via staff).
export function CancelReservationButton({ id, code, isTest, preview }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<"wallet" | "card">("wallet");
  const [destination, setDestination] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function confirm() {
    setError(null);
    start(async () => {
      const r = await cancelMyReservation(
        id,
        preview.needsRefundMethod ? { refundMethod: method, refundDestination: method === "card" ? destination : undefined } : {},
      );
      if (r.ok) {
        setOpen(false);
        router.refresh();
      } else if (r.error === "UNAUTHORIZED") {
        router.push("/auth?next=" + encodeURIComponent(`/account/reservations/${id}`));
      } else {
        setError(r.error);
      }
    });
  }

  const hasMoney = preview.forfeitAmount > 0 || preview.refundAmount > 0;

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-secondary w-full text-danger">
        لغو رزرو
      </button>
      {open && (
        <Modal open onClose={() => !pending && setOpen(false)} title="لغو رزرو" description={code ? `کد رزرو ${code}` : undefined} size="sm">
          <div className="space-y-4">
            <div className="bg-bg-subtle rounded-xl p-4 space-y-2 text-sm">
              <p>{preview.text}</p>
              {hasMoney && (
                <div className="border-t border-border pt-2 space-y-1.5">
                  {preview.forfeitAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-fg-muted">سوخت می‌شود</span>
                      <span className="tabular-nums font-medium text-danger">{formatToman(preview.forfeitAmount)}</span>
                    </div>
                  )}
                  {preview.refundAmount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-fg-muted">عودت داده می‌شود</span>
                      <span className="tabular-nums font-medium text-success">{formatToman(preview.refundAmount)}</span>
                    </div>
                  )}
                </div>
              )}
              {isTest && preview.refundAmount > 0 && (
                <p className="text-xs text-warning">این بیعانه با درگاه آزمایشی پرداخت شده و مبلغ واقعی جابه‌جا نمی‌شود.</p>
              )}
            </div>

            {preview.needsRefundMethod && (
              <fieldset className="space-y-2">
                <legend className="label">روش عودت مبلغ</legend>
                <MethodOption
                  checked={method === "wallet"}
                  onSelect={() => setMethod("wallet")}
                  title="انتقال فوری به کیف پول"
                  desc="مبلغ همین حالا به کیف پول شما اضافه می‌شود و در مراجعه‌ی بعدی از هزینه کسر می‌شود."
                />
                <MethodOption
                  checked={method === "card"}
                  onSelect={() => setMethod("card")}
                  title="واریز به کارت بانکی"
                  desc="پس از بررسی، مجموعه مبلغ را به کارت یا شبای شما واریز می‌کند."
                />
                {method === "card" && (
                  <div className="pt-1">
                    <label className="label" htmlFor="refund-dest">شماره کارت ۱۶ رقمی یا شبا (IR + ۲۴ رقم)</label>
                    <input
                      id="refund-dest"
                      className="input dir-ltr text-left tabular-nums"
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                      placeholder="0000 0000 0000 0000"
                      maxLength={40}
                      autoComplete="off"
                    />
                  </div>
                )}
              </fieldset>
            )}

            {error && <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{error}</div>}

            <div className="flex gap-2">
              <button
                onClick={confirm}
                disabled={pending || (preview.needsRefundMethod && method === "card" && !destination.trim())}
                className="btn-danger flex-1"
              >
                {pending ? "در حال لغو..." : "تأیید و لغو رزرو"}
              </button>
              <button onClick={() => setOpen(false)} disabled={pending} className="btn-secondary">
                انصراف
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function MethodOption({ checked, onSelect, title, desc }: { checked: boolean; onSelect: () => void; title: string; desc: string }) {
  return (
    <label
      className={cn(
        "flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition-colors",
        checked ? "border-brand bg-brand/5" : "border-border hover:border-border-strong",
      )}
    >
      <input type="radio" name="refund-method" checked={checked} onChange={onSelect} className="mt-1 accent-brand" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-fg-muted mt-0.5">{desc}</span>
      </span>
    </label>
  );
}
