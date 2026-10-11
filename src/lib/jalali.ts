import moment from "moment-jalaali";

moment.loadPersian({ usePersianDigits: true, dialect: "persian-modern" });

export function toJalali(date: Date | string): string {
  return moment(date).format("jYYYY/jMM/jDD");
}

export function toJalaliDateTime(date: Date | string): string {
  return moment(date).format("jYYYY/jMM/jDD HH:mm");
}

export function toJalaliFriendly(date: Date | string): string {
  return moment(date).format("dddd jD jMMMM jYYYY");
}

export function toJalaliTime(date: Date | string): string {
  return moment(date).format("HH:mm");
}

// Get day-of-week index (0 = Saturday, 6 = Friday) — Persian week
export function jalaliDayOfWeek(date: Date): number {
  const d = date.getDay(); // 0 = Sunday
  // Convert: Sun(0)→1, Mon(1)→2, Tue(2)→3, Wed(3)→4, Thu(4)→5, Fri(5)→6, Sat(6)→0
  return (d + 1) % 7;
}

export function jalaliDayName(idx: number): string {
  const names = ["شنبه", "یک‌شنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه"];
  return names[idx] ?? "";
}

export function startOfDay(d?: Date): Date {
  const date = d ? new Date(d) : new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

export function endOfDay(d?: Date): Date {
  const date = d ? new Date(d) : new Date();
  date.setHours(23, 59, 59, 999);
  return date;
}
