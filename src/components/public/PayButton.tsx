"use client";

import { useState, useTransition } from "react";
import { startPublicPayment } from "@/actions/public";

export function PayButton({ invoiceId, amountLabel }: { invoiceId: string; amountLabel: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function pay() {
    setError(null);
    start(async () => {
      const r = await startPublicPayment(invoiceId);
      if (r.url) {
        window.location.href = r.url;
      } else {
        setError(r.error ?? "خطا در اتصال به درگاه");
      }
    });
  }

  return (
    <div className="space-y-2">
      <button onClick={pay} disabled={pending} className="btn-success w-full h-12 text-base">
        {pending ? "در حال انتقال به درگاه..." : `پرداخت آنلاین ${amountLabel}`}
      </button>
      {error && (
        <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm text-center">{error}</div>
      )}
      <div className="flex items-center justify-center gap-1.5 text-xs text-fg-subtle">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
        <span>پرداخت امن از طریق درگاه بانکی</span>
      </div>
    </div>
  );
}
