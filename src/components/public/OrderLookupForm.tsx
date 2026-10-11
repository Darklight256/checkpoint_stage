"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function OrderLookupForm({ size = "lg" }: { size?: "lg" | "sm" }) {
  const router = useRouter();
  const [code, setCode] = useState("");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const c = code.trim();
    if (!c) return;
    router.push(`/pay?order=${encodeURIComponent(c)}`);
  }

  return (
    <form onSubmit={submit} className="flex flex-col sm:flex-row gap-2">
      <input
        className={`input flex-1 dir-ltr text-center ${size === "lg" ? "h-12 text-lg tracking-widest" : ""}`}
        inputMode="numeric"
        placeholder="کد سفارش (مثال: ۱۰۴۲)"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      <button type="submit" className={`btn-primary ${size === "lg" ? "h-12 px-8 text-base" : "px-6"}`}>
        مشاهده و پرداخت
      </button>
    </form>
  );
}
