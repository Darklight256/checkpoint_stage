// Formatting utilities — currency, time, numbers
// Persian-friendly. Defaults to Toman.

export function formatToman(amount: number, opts?: { unit?: boolean }): string {
  const rounded = Math.round(amount);
  const formatted = new Intl.NumberFormat("fa-IR", {
    maximumFractionDigits: 0,
  }).format(rounded);
  return opts?.unit === false ? formatted : `${formatted} تومان`;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat("fa-IR").format(n);
}

// Convert Latin digits to Persian
export function toPersianDigits(input: string | number): string {
  const persian = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
  return String(input).replace(/\d/g, (d) => persian[+d]);
}

// Convert Persian digits to Latin
export function toLatinDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}

// Format duration in minutes as "Xh Ym" (Persian)
export function formatDuration(minutes: number): string {
  const totalSeconds = Math.max(0, Math.round(minutes * 60));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return `${toPersianDigits(h)}س ${toPersianDigits(m)}د`;
  if (m > 0) return `${toPersianDigits(m)}د ${toPersianDigits(s)}ث`;
  return `${toPersianDigits(s)}ث`;
}

// Format duration in seconds as HH:MM:SS for live timer
export function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}
