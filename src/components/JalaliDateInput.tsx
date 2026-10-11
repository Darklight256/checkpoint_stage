"use client";

import { useState, useEffect, useRef } from "react";
import moment from "moment-jalaali";
import { toLatinDigits } from "@/lib/format";
import { cn } from "@/lib/cn";

moment.loadPersian({ usePersianDigits: false, dialect: "persian-modern" });

interface Props {
  name: string;
  defaultValue?: string; // ISO YYYY-MM-DD or empty
  placeholder?: string;
  className?: string;
  required?: boolean;
}

const JALALI_MONTHS = [
  "فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
  "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند",
];

const WEEKDAYS = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

export function JalaliDateInput({
  name,
  defaultValue = "",
  placeholder = "۱۴۰۴/۰۱/۰۱",
  className,
  required,
}: Props) {
  const [iso, setIso] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Click outside to close
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const display = iso ? moment(iso).format("jYYYY/jMM/jDD") : "";

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <input type="hidden" name={name} value={iso} />
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "input text-right cursor-pointer flex items-center justify-between gap-2",
          !iso && "text-fg-subtle",
        )}
      >
        <span>{display || placeholder}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      </button>

      {open && (
        <Calendar
          isoValue={iso}
          onPick={(v) => { setIso(v); setOpen(false); }}
          onClear={() => { setIso(""); setOpen(false); }}
        />
      )}
      {required && (
        <input
          tabIndex={-1}
          required
          aria-hidden
          value={iso}
          onChange={() => {}}
          className="sr-only h-0 w-0 absolute"
          style={{ opacity: 0, pointerEvents: "none" }}
        />
      )}
    </div>
  );
}

function Calendar({
  isoValue,
  onPick,
  onClear,
}: {
  isoValue: string;
  onPick: (iso: string) => void;
  onClear: () => void;
}) {
  // Working month (jalali year/month)
  const initial = isoValue ? moment(isoValue) : moment();
  const [jYear, setJYear] = useState(initial.jYear());
  const [jMonth, setJMonth] = useState(initial.jMonth());

  // Calculate days for the visible month
  const firstOfMonth = moment(`${jYear}/${pad(jMonth + 1)}/01`, "jYYYY/jMM/jDD");
  const daysInMonth = jMonth < 6 ? 31 : jMonth < 11 ? 30 : (moment as unknown as { jIsLeapYear: (y: number) => boolean }).jIsLeapYear(jYear) ? 30 : 29;

  // First weekday: 0=Sat, 6=Fri (Persian week)
  const firstDow = (firstOfMonth.day() + 1) % 7;

  const cells: (number | null)[] = [
    ...Array(firstDow).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  function changeMonth(delta: number) {
    let m = jMonth + delta;
    let y = jYear;
    if (m < 0) { m = 11; y--; }
    if (m > 11) { m = 0; y++; }
    setJMonth(m);
    setJYear(y);
  }

  const todayIso = moment().format("YYYY-MM-DD");
  const selectedIso = isoValue;

  return (
    <div className="absolute z-30 mt-1 right-0 w-72 card p-3 shadow-2xl animate-fade_in">
      <div className="flex items-center justify-between mb-2">
        <button
          type="button"
          onClick={() => changeMonth(-1)}
          className="btn-icon h-8 w-8"
        >
          ‹
        </button>
        <div className="font-semibold text-sm">
          {JALALI_MONTHS[jMonth]} {toLatinDigits(String(jYear))}
        </div>
        <button
          type="button"
          onClick={() => changeMonth(1)}
          className="btn-icon h-8 w-8"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-xs text-center text-fg-subtle mb-1">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1">{w}</div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (d == null) return <div key={i} />;
          const m = moment(`${jYear}/${pad(jMonth + 1)}/${pad(d)}`, "jYYYY/jMM/jDD");
          const iso = m.format("YYYY-MM-DD");
          const isToday = iso === todayIso;
          const isSelected = iso === selectedIso;
          return (
            <button
              key={i}
              type="button"
              onClick={() => onPick(iso)}
              className={cn(
                "h-8 rounded-lg text-sm transition-colors",
                "hover:bg-bg-subtle",
                isSelected && "bg-brand text-white hover:bg-brand-hover",
                !isSelected && isToday && "bg-warning/15 text-warning font-bold",
              )}
            >
              {d}
            </button>
          );
        })}
      </div>

      <div className="flex gap-1.5 mt-3 pt-2 border-t border-border">
        <button
          type="button"
          onClick={() => onPick(moment().format("YYYY-MM-DD"))}
          className="btn-secondary text-xs flex-1"
        >
          امروز
        </button>
        <button
          type="button"
          onClick={onClear}
          className="btn-ghost text-xs flex-1"
        >
          پاک
        </button>
      </div>
    </div>
  );
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
