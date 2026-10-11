"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { completeSignup, updateCustomerProfile } from "@/actions/customer-auth";
import { toPersianDigits } from "@/lib/format";
import { JalaliBirthDateSelect } from "./JalaliBirthDateSelect";

interface Props {
  mode: "signup" | "edit";
  phone: string;
  next?: string | null;
  defaults: { fullName: string; birthDate: string; gender: string; email: string };
}

// Onboarding ("تکمیل اطلاعات") and profile edit share the same fields.
export function ProfileForm({ mode, phone, next, defaults }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    setSaved(false);
    start(async () => {
      if (mode === "signup") {
        // Redirects on success; only a failure comes back.
        const r = await completeSignup(fd);
        if (r && !r.ok) setError(r.error);
        return;
      }
      const r = await updateCustomerProfile(fd);
      if (r.ok) {
        setSaved(true);
        router.refresh();
      } else if (r.error === "UNAUTHORIZED") {
        router.push("/auth?next=" + encodeURIComponent("/account/profile"));
      } else {
        setError(r.error);
      }
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}

      <div>
        <span className="label">شماره موبایل</span>
        <div className="input bg-bg-subtle flex items-center justify-between gap-2">
          <span className="dir-ltr tabular-nums">{toPersianDigits(phone)}</span>
          <span className="badge-success">تأیید شده ✓</span>
        </div>
      </div>

      <div>
        <label className="label" htmlFor="fullName">نام و نام خانوادگی *</label>
        <input
          id="fullName"
          name="fullName"
          className="input"
          defaultValue={defaults.fullName}
          required
          minLength={2}
          maxLength={60}
          autoComplete="name"
          autoFocus={mode === "signup"}
        />
      </div>

      <div>
        <span className="label">تاریخ تولد (اختیاری)</span>
        <JalaliBirthDateSelect name="birthDate" defaultValue={defaults.birthDate} />
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label" htmlFor="gender">جنسیت (اختیاری)</label>
          <select id="gender" name="gender" className="select" defaultValue={defaults.gender}>
            <option value="">انتخاب نشده</option>
            <option value="male">آقا</option>
            <option value="female">خانم</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="email">ایمیل (اختیاری)</label>
          <input
            id="email"
            name="email"
            type="email"
            className="input dir-ltr text-left"
            defaultValue={defaults.email}
            maxLength={120}
            autoComplete="email"
            placeholder="name@example.com"
          />
        </div>
      </div>

      {error && <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{error}</div>}
      {saved && <div className="bg-success/10 text-success rounded-xl px-3 py-2 text-sm">تغییرات ذخیره شد ✓</div>}

      <button type="submit" disabled={pending} className="btn-primary w-full h-12 text-base">
        {pending ? "در حال ذخیره..." : mode === "signup" ? "ذخیره و ادامه" : "ذخیره تغییرات"}
      </button>
    </form>
  );
}
