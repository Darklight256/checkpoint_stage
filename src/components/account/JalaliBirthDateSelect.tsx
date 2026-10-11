"use client";

import { useState } from "react";
import moment from "moment-jalaali";
import { toPersianDigits } from "@/lib/format";

const JALALI_MONTHS = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
];
const FIRST_YEAR = 1300;

const pad = (n: number) => String(n).padStart(2, "0");

// Gregorian ISO "YYYY-MM-DD" → Jalali parts (month 1-based). Numeric getters only,
// so moment's global Persian-digit setting can't leak into the value.
function fromIso(iso: string): { y: number; m: number; d: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const g = moment(iso, "YYYY-MM-DD");
  return g.isValid() ? { y: g.jYear(), m: g.jMonth() + 1, d: g.jDate() } : null;
}

function toIso(y: number, m: number, d: number): string {
  const g = moment(`${y}/${m}/${d}`, "jYYYY/jM/jD");
  return `${g.year()}-${pad(g.month() + 1)}-${pad(g.date())}`;
}

// Birth date as three selects (روز / ماه / سال) writing a hidden Gregorian ISO
// input. Empty is allowed; a partly filled date submits "".
export function JalaliBirthDateSelect({ name = "birthDate", defaultValue = "" }: { name?: string; defaultValue?: string }) {
  const init = fromIso(defaultValue);
  const [y, setY] = useState(init?.y ?? 0);
  const [m, setM] = useState(init?.m ?? 0);
  const [d, setD] = useState(init?.d ?? 0);

  const thisYear = moment().jYear();
  const days = y && m ? moment.jDaysInMonth(y, m - 1) : 31;
  const day = Math.min(d, days);
  const iso = y && m && day ? toIso(y, m, day) : "";
  const partial = !iso && (y || m || d);

  const years: number[] = [];
  for (let i = thisYear; i >= FIRST_YEAR; i--) years.push(i);

  return (
    <div>
      <input type="hidden" name={name} value={iso} />
      <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
        <select className="select px-2" aria-label="روز" value={day || ""} onChange={(e) => setD(+e.target.value)}>
          <option value="">روز</option>
          {Array.from({ length: days }, (_, i) => i + 1).map((v) => (
            <option key={v} value={v}>{toPersianDigits(v)}</option>
          ))}
        </select>
        <select className="select px-2" aria-label="ماه" value={m || ""} onChange={(e) => setM(+e.target.value)}>
          <option value="">ماه</option>
          {JALALI_MONTHS.map((label, i) => (
            <option key={label} value={i + 1}>{label}</option>
          ))}
        </select>
        <select className="select px-2" aria-label="سال" value={y || ""} onChange={(e) => setY(+e.target.value)}>
          <option value="">سال</option>
          {years.map((v) => (
            <option key={v} value={v}>{toPersianDigits(v)}</option>
          ))}
        </select>
      </div>
      {partial ? <p className="text-xs text-warning mt-1.5">برای ثبت تاریخ تولد، روز و ماه و سال را کامل انتخاب کنید.</p> : null}
    </div>
  );
}
