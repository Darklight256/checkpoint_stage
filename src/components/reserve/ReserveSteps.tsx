import Link from "next/link";
import { cn } from "@/lib/cn";
import { toPersianDigits } from "@/lib/format";

const STEPS = ["دسته‌بندی", "بازی", "زمان و سیستم", "تأیید"];

// Wizard step indicator (دسته‌بندی ← بازی ← زمان و سیستم ← تأیید). Finished
// steps link back when an href is given.
export function ReserveSteps({ current, hrefs = [] }: { current: 1 | 2 | 3 | 4; hrefs?: (string | null)[] }) {
  return (
    <ol className="flex items-center gap-1.5 text-[11px] sm:text-xs" aria-label="مراحل رزرو">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const done = n < current;
        const href = done ? hrefs[i] : null;
        const body = (
          <>
            <span
              className={cn(
                "h-6 w-6 rounded-full flex items-center justify-center font-bold shrink-0",
                done ? "bg-success/15 text-success" : n === current ? "bg-brand text-white" : "bg-bg-subtle text-fg-subtle",
              )}
            >
              {done ? "✓" : toPersianDigits(n)}
            </span>
            <span className={cn("whitespace-nowrap", n === current ? "font-semibold text-fg" : "text-fg-muted")}>
              {label}
            </span>
          </>
        );
        return (
          <li key={label} className="flex items-center gap-1.5 min-w-0" aria-current={n === current ? "step" : undefined}>
            {i > 0 && <span className="h-px w-3 sm:w-6 bg-border shrink-0" />}
            {href ? (
              <Link href={href} className="flex items-center gap-1.5 hover:text-brand">{body}</Link>
            ) : (
              <span className="flex items-center gap-1.5">{body}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// "/reserve?platform=…&game=…&date=…" with empty values dropped.
export function reserveHref(q: { platform?: string | null; game?: string | null; date?: string | null; players?: number | null }) {
  const p = new URLSearchParams();
  if (q.platform) p.set("platform", q.platform);
  if (q.game) p.set("game", q.game);
  if (q.date) p.set("date", q.date);
  if (q.players && q.players > 1) p.set("players", String(q.players));
  const s = p.toString();
  return "/reserve" + (s ? "?" + s : "");
}
