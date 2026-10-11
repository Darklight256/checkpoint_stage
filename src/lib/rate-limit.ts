// Tiny in-memory fixed-window rate limiter. Single-container deploy, so a
// process-local map is sufficient to blunt brute-force login attempts.

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export interface RateResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

// Allows `limit` hits per `windowMs` for a given key. Call on each attempt.
export function rateLimit(key: string, limit: number, windowMs: number): RateResult {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1, retryAfterSec: 0 };
  }
  b.count += 1;
  if (b.count > limit) {
    return { ok: false, remaining: 0, retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
  }
  return { ok: true, remaining: limit - b.count, retryAfterSec: 0 };
}

// Clears a key's counter (e.g. after a successful login).
export function rateLimitReset(key: string): void {
  buckets.delete(key);
}

// Best-effort sweep so the map can't grow unbounded.
export function rateLimitSweep(): void {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}
