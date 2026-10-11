"use client";

import { useEffect, useState } from "react";
import { formatTimer, toPersianDigits } from "@/lib/format";

interface LiveTimerProps {
  startedAt: string | Date;
  // Total paused milliseconds *up to now* (snapshot from server)
  pausedMs?: number;
  // Whether the timer is currently paused (frozen)
  isPaused?: boolean;
  // When the current pause began (ISO string)
  pausedAt?: string | Date | null;
  className?: string;
}

export function LiveTimer({
  startedAt,
  pausedMs = 0,
  isPaused = false,
  pausedAt,
  className,
}: LiveTimerProps) {
  const start = new Date(startedAt).getTime();
  const pausedAtMs = pausedAt ? new Date(pausedAt).getTime() : null;

  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  let elapsedMs: number;
  if (isPaused && pausedAtMs) {
    // Freeze at the pause moment, but keep prior pauses subtracted
    elapsedMs = pausedAtMs - start - pausedMs;
  } else {
    // Live mode: subtract any historical paused time
    elapsedMs = now - start - pausedMs;
  }
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000));

  return (
    <span className={`tabular-nums ${className ?? ""}`}>
      {toPersianDigits(formatTimer(seconds))}
    </span>
  );
}
