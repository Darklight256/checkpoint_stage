"use client";

import { useEffect, useState, useTransition } from "react";
import { requestOtp, verifyOtp } from "@/actions/customer-auth";
import { toLatinDigits, toPersianDigits } from "@/lib/format";

const CODE_LEN = 5;

// Two steps: phone → SMS code. verifyOtp redirects by itself on success
// (to `next`/account, or onboarding for a new number).
export function AuthForm({ next }: { next: string | null }) {
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function send() {
    setError(null);
    start(async () => {
      const r = await requestOtp(phone);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setPhone(r.phone);
      setStep("code");
      setCode("");
      setCooldown(r.cooldownSec);
      setDevCode(r.devCode ?? null);
    });
  }

  function verify(value: string) {
    if (pending) return;
    setError(null);
    start(async () => {
      const r = await verifyOtp(phone, value, next ?? undefined);
      if (r && !r.ok) setError(r.error);
    });
  }

  function onCode(raw: string) {
    const v = toLatinDigits(raw).replace(/\D/g, "").slice(0, CODE_LEN);
    setCode(v);
    // Auto-submit once complete (SMS autofill / paste).
    if (v.length === CODE_LEN && v !== code) verify(v);
  }

  const errorBox = error && (
    <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{error}</div>
  );

  if (step === "phone") {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="space-y-4"
      >
        <div>
          <label className="label" htmlFor="phone">شماره موبایل</label>
          <input
            id="phone"
            className="input dir-ltr text-center h-12 text-lg tracking-wider tabular-nums"
            inputMode="numeric"
            autoComplete="tel"
            placeholder="۰۹۱۲ ۱۲۳ ۴۵۶۷"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            maxLength={20}
            required
            autoFocus
          />
        </div>
        {errorBox}
        <button type="submit" disabled={pending || !phone.trim()} className="btn-primary w-full h-12 text-base">
          {pending ? "در حال ارسال..." : "دریافت کد تأیید"}
        </button>
      </form>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        verify(code);
      }}
      className="space-y-4"
    >
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-fg-muted">
          کد به شماره{" "}
          <span className="dir-ltr inline-block text-fg font-medium tabular-nums">{toPersianDigits(toLatinDigits(phone))}</span>{" "}
          ارسال شد.
        </span>
        <button
          type="button"
          className="btn-ghost text-xs px-2 py-1 shrink-0"
          onClick={() => {
            setStep("phone");
            setError(null);
            setDevCode(null);
          }}
        >
          ویرایش شماره
        </button>
      </div>

      {devCode && (
        <div className="bg-warning/10 text-warning rounded-xl px-3 py-2 text-sm">
          حالت توسعه — پیامک ارسال نشد. کد:{" "}
          <span className="dir-ltr inline-block font-mono font-bold tracking-widest">{devCode}</span>
        </div>
      )}

      <div>
        <label className="label" htmlFor="code">کد تأیید ۵ رقمی</label>
        <input
          id="code"
          className="input dir-ltr text-center h-12 text-2xl tracking-[0.5em] tabular-nums"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="-----"
          value={toPersianDigits(code)}
          onChange={(e) => onCode(e.target.value)}
          maxLength={CODE_LEN}
          required
          autoFocus
        />
      </div>
      {errorBox}
      <button type="submit" disabled={pending || code.length !== CODE_LEN} className="btn-primary w-full h-12 text-base">
        {pending ? "در حال بررسی..." : "ورود"}
      </button>

      <div className="text-center text-sm">
        {cooldown > 0 ? (
          <span className="text-fg-muted tabular-nums">ارسال مجدد کد تا {toPersianDigits(cooldown)} ثانیه‌ی دیگر</span>
        ) : (
          <button type="button" onClick={send} disabled={pending} className="text-brand hover:underline disabled:opacity-50">
            ارسال مجدد کد
          </button>
        )}
      </div>
    </form>
  );
}
