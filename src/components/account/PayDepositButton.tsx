"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { startDepositPayment } from "@/actions/reservations";

// Straight to the gateway (re-holds an expired slot when it is still free).
export function PayDepositButton({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<{ text: string; retryUrl?: string } | null>(null);

  function pay() {
    setError(null);
    start(async () => {
      const r = await startDepositPayment(id);
      if (r.ok) {
        window.location.href = r.redirectUrl;
      } else if (r.error === "UNAUTHORIZED") {
        router.push("/auth?next=" + encodeURIComponent(`/account/reservations/${id}`));
      } else {
        setError({ text: r.error, retryUrl: r.retryUrl });
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-2">
      <button onClick={pay} disabled={pending} className="btn-primary w-full h-12 text-base">
        {pending ? "در حال انتقال به درگاه..." : label}
      </button>
      {error && (
        <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">
          {error.text}
          {error.retryUrl && (
            <Link href={error.retryUrl} className="block mt-1 font-medium underline">انتخاب زمان دیگر</Link>
          )}
        </div>
      )}
    </div>
  );
}
