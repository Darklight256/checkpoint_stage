// Pure, dependency-free helpers for draining the offline action queue without
// tripping the server's sync-body cap. No Capacitor/DOM imports on purpose, so
// the anti-413 chunking + drain logic can be exercised in plain Node — see
// scripts/verify-sync-drain.ts.
//
// Background: each session_end action can carry a ~1MB base64 receipt photo.
// /api/mobile/sync caps the request body at 8MB (MAX_SYNC_BYTES). Posting a long
// offline backlog in one body would 413 and never process, wedging the queue
// permanently. So we send it in body-bounded chunks instead.

export interface SyncResult {
  results?: { clientRef?: string; ok?: boolean }[];
}

// Greedily pack actions from the FRONT of the queue into a single request body,
// stopping before EITHER the per-request action count OR the byte budget would be
// exceeded. Always returns at least one action when `all` is non-empty: a lone
// oversized action still goes out on its own (a chunk of 1) so it can never block
// everything behind it. The server slices to 200 and dedups by clientRef, so a
// partial send is always safe.
export function firstChunk(all: any[], maxCount: number, maxBytes: number): any[] {
  const chunk: any[] = [];
  let bytes = 0;
  for (const a of all) {
    const sz = JSON.stringify(a).length;
    if (chunk.length && (chunk.length >= maxCount || bytes + sz > maxBytes)) break;
    chunk.push(a);
    bytes += sz;
  }
  return chunk;
}

// Drain the action queue in body-bounded chunks. Each chunk is an independent,
// idempotent request, so the queue self-heals across rounds. Stops when the queue
// is empty, when a round acks nothing (a chunk the server keeps rejecting would
// otherwise spin), or when the round guard trips. `sync` may throw (network / a
// 401 UnauthorizedError) — that propagates to the caller, which keeps the queue
// for the next flush.
export async function drainActions(deps: {
  getActions: () => Promise<any[]>;
  removeAcked: (refs: string[]) => Promise<void>;
  sync: (chunk: any[]) => Promise<SyncResult>;
  maxCount: number;
  maxBytes: number;
  maxRounds?: number;
}): Promise<void> {
  const { getActions, removeAcked, sync, maxCount, maxBytes, maxRounds = 50 } = deps;
  for (let round = 0; round < maxRounds; round++) {
    const all = await getActions();
    if (!all.length) return;
    const chunk = firstChunk(all, maxCount, maxBytes);
    const r = await sync(chunk);
    const okRefs = [
      ...new Set(
        (r.results || [])
          .filter((x) => x.ok && x.clientRef)
          .map((x) => x.clientRef as string),
      ),
    ];
    await removeAcked(okRefs);
    // Nothing acked → a chunk the server keeps rejecting; stop to avoid a tight
    // loop (it retries on the next flush). Otherwise loop until the queue drains.
    if (!okRefs.length || (await getActions()).length === 0) return;
  }
}
