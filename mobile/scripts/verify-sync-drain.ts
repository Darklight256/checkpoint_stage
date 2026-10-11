// Verifies the offline action-queue drain can NOT wedge against the server's 8MB
// sync-body cap. Runs the REAL chunk/drain logic from ../src/sync.ts against a
// fake server that enforces the same cap (mirrors readJsonCapped + the route's
// 200-slice + clientRef idempotency) and an in-memory store that mirrors the
// mutex discipline of ../src/store.ts.
//
//   Run:  node mobile/scripts/verify-sync-drain.ts
//
// Exits non-zero if any check fails.

import { drainActions, firstChunk } from "../src/sync.ts";

// Must match main.ts and the server route.
const ACT_MAX = 100;
const ACT_MAX_BYTES = 6_000_000;
const MAX_SYNC_BYTES = 8 * 1024 * 1024; // server's MAX_SYNC_BYTES

let failures = 0;
function check(cond: boolean, msg: string) {
  console.log(`  ${cond ? "✅" : "❌"} ${msg}`);
  if (!cond) failures++;
}
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

// A session_end action carrying a base64 receipt photo of `proofLen` chars, plus
// a Persian comment (multi-byte) to stress the UTF-8 vs string-length gap.
function mkEnd(i: number, proofLen: number) {
  return {
    type: "session_end",
    clientRef: "end_" + i,
    sessionClientRef: "sess_" + i,
    endedAt: "2026-06-15T20:00:00.000Z",
    payment: {
      clientRef: "pay_" + i,
      amount: 150000,
      method: "transfer",
      comment: "کارت‌به‌کارت ساعت ۲۱ — رسید پیوست",
      proofImage: "data:image/jpeg;base64," + "A".repeat(proofLen),
    },
  };
}

// Mirrors readJsonCapped (cap on the real UTF-8 body) + the route (slice 200,
// idempotent ok by clientRef).
function makeServer(maxBytes = MAX_SYNC_BYTES) {
  const calls: { n: number; bytes: number }[] = [];
  return {
    calls,
    async handle(chunk: any[]) {
      const bytes = Buffer.byteLength(JSON.stringify({ actions: chunk }), "utf8");
      calls.push({ n: chunk.length, bytes });
      if (bytes > maxBytes) throw Object.assign(new Error("payload_too_large"), { status: 413 });
      const sliced = chunk.slice(0, 200);
      return { results: sliced.map((a) => ({ clientRef: a.clientRef, ok: true })) };
    },
  };
}

// Mirrors store.ts: async Preferences-style get/set + an optional RMW mutex.
function makeStore(initial: any[] = [], { locked = true } = {}) {
  let raw = JSON.stringify(initial);
  const getJSON = async () => { await tick(); return JSON.parse(raw); };
  const setJSON = async (v: any) => { await tick(); raw = JSON.stringify(v); };
  let lock: Promise<unknown> = Promise.resolve();
  const withLock = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = lock.then(fn, fn);
    lock = run.catch(() => {});
    return run;
  };
  const wrap = locked ? withLock : (fn: () => Promise<any>) => fn();
  return {
    pendingActions: () => getJSON(),
    pushAction: (a: any) => wrap(async () => { const q = await getJSON(); q.push(a); await setJSON(q); }),
    removeActions: (refs: string[]) => {
      if (!refs.length) return Promise.resolve();
      return wrap(async () => {
        const drop = new Set(refs);
        const q = await getJSON();
        await setJSON(q.filter((a: any) => !drop.has(a.clientRef)));
      });
    },
    dump: () => JSON.parse(raw),
  };
}

const MB = (b: number) => (b / 1024 / 1024).toFixed(2) + "MB";

async function main() {
  // ── Test 1: a backlog that exceeds the cap drains across multiple sub-8MB POSTs.
  console.log("\nTest 1 — 10×~1MB photo actions (~10MB total) drain without 413");
  {
    const store = makeStore(Array.from({ length: 10 }, (_, i) => mkEnd(i, 1_000_000)));
    const server = makeServer();
    await drainActions({
      getActions: () => store.pendingActions(),
      removeAcked: (refs) => store.removeActions(refs),
      sync: (c) => server.handle(c),
      maxCount: ACT_MAX,
      maxBytes: ACT_MAX_BYTES,
    });
    const maxBytes = Math.max(...server.calls.map((c) => c.bytes));
    console.log(`     ${server.calls.length} requests, sizes: ${server.calls.map((c) => MB(c.bytes)).join(", ")}`);
    check(store.dump().length === 0, "queue fully drained");
    check(server.calls.length > 1, `split into multiple requests (${server.calls.length})`);
    check(maxBytes < MAX_SYNC_BYTES, `every request under 8MB (max ${MB(maxBytes)})`);
  }

  // ── Test 2 (control): the OLD single-shot POST 413s on the same backlog.
  console.log("\nTest 2 — control: the pre-fix single POST of the whole queue 413s");
  {
    const all = Array.from({ length: 10 }, (_, i) => mkEnd(i, 1_000_000));
    const oneShotBytes = Buffer.byteLength(JSON.stringify({ actions: all }), "utf8");
    let status = 0;
    try { await makeServer().handle(all); } catch (e: any) { status = e.status; }
    check(oneShotBytes > MAX_SYNC_BYTES, `whole-queue body is over 8MB (${MB(oneShotBytes)})`);
    check(status === 413, "server rejects the whole-queue body with 413");
  }

  // ── Test 3: a lone oversized action is never silently dropped (chunk-of-1),
  // and the capture-time cap is what keeps it sendable.
  console.log("\nTest 3 — lone oversized action: chunk-of-1, no silent drop");
  {
    // 7MB legacy photo (> the 6MB chunk budget, < the 8MB server cap): goes out alone.
    check(firstChunk([mkEnd(0, 7_000_000)], ACT_MAX, ACT_MAX_BYTES).length === 1,
      "action bigger than the chunk budget still forms a chunk of 1");
    const store = makeStore([mkEnd(0, 7_000_000)]);
    const server = makeServer();
    await drainActions({
      getActions: () => store.pendingActions(),
      removeAcked: (refs) => store.removeActions(refs),
      sync: (c) => server.handle(c),
      maxCount: ACT_MAX,
      maxBytes: ACT_MAX_BYTES,
    });
    check(store.dump().length === 0, "lone 7MB action sent and drained (under 8MB)");
    // A photo big enough to exceed 8MB alone would still 413 — which is exactly
    // why main.ts caps proofImage at MAX_PROOF_CHARS (1M) at capture time.
    const huge = mkEnd(0, 9_000_000);
    check(firstChunk([huge], ACT_MAX, ACT_MAX_BYTES).length === 1,
      "even a >8MB action is returned (not dropped); capture-time cap prevents creating it");
  }

  // ── Test 4: a session ended mid-drain is not clobbered by removeActions.
  console.log("\nTest 4 — concurrent push during drain: mutex prevents lost writes");
  {
    // Deterministically reproduce the stale-snapshot window: removeActions reads
    // the queue, then push commits a new action, then removeActions commits its
    // (now stale) filtered snapshot. Without a lock this drops the pushed action.
    async function run({ locked }: { locked: boolean }): Promise<string[]> {
      const a = { clientRef: "a" }, b = { clientRef: "b" }, c = { clientRef: "c" }, d = { clientRef: "d" };
      let raw = JSON.stringify([a, b, c]);
      const get = async () => { await tick(); return JSON.parse(raw); };
      const set = async (v: any) => { await tick(); raw = JSON.stringify(v); };
      let lock: Promise<unknown> = Promise.resolve();
      const withLock = <T>(fn: () => Promise<T>): Promise<T> => { const r = lock.then(fn, fn); lock = r.catch(() => {}); return r; };
      const wrap = locked ? withLock : (fn: () => Promise<any>) => fn();

      let openGate: () => void = () => {};
      const gate = locked ? Promise.resolve() : new Promise<void>((r) => (openGate = r));

      const removeAcked = () => wrap(async () => {
        const q = await get();           // snapshot [a,b,c]
        await gate;                       // (unlocked only) let push commit first
        const drop = new Set(["a"]);
        await set(q.filter((x: any) => !drop.has(x.clientRef)));
      });
      const push = () => wrap(async () => {
        const q = await get();
        q.push(d);
        await set(q);
        openGate();                       // (unlocked only) now release removeAcked
      });
      await Promise.all([removeAcked(), push()]);
      return JSON.parse(raw).map((x: any) => x.clientRef);
    }

    const unlocked = await run({ locked: false });
    const locked = await run({ locked: true });
    console.log(`     unlocked → [${unlocked}]   locked → [${locked}]`);
    check(!unlocked.includes("d"), "WITHOUT lock: pushed action 'd' is lost (the bug)");
    check(locked.includes("d") && !locked.includes("a"),
      "WITH lock: 'd' preserved and acked 'a' removed");
  }

  console.log(`\n${failures === 0 ? "✅ ALL CHECKS PASSED" : `❌ ${failures} CHECK(S) FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error("verify script crashed:", e); process.exit(2); });
