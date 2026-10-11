import { Preferences } from "@capacitor/preferences";

// Tiny Preferences-backed persistence for token, cached bootstrap, open sessions,
// and the two offline queues (location pings + worker actions). Everything lives
// in ONE durable store (Android SharedPreferences) so open-session state and the
// queues can't diverge across an app kill or a WebView storage clear.

async function getJSON<T>(key: string, def: T): Promise<T> {
  const v = (await Preferences.get({ key })).value;
  if (!v) return def;
  try { return JSON.parse(v) as T; } catch { return def; }
}
async function setJSON(key: string, value: unknown): Promise<void> {
  await Preferences.set({ key, value: JSON.stringify(value) });
}

// Serialize read-modify-write on each queue so concurrent producers/consumers
// can't both read the same snapshot and clobber each other's write:
//   • location: a background GPS fix (pushLocation) vs a sync drain (dropLocations)
//   • action:   a session ended mid-drain (pushAction) vs removeActions
let locLock: Promise<unknown> = Promise.resolve();
function withLocLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = locLock.then(fn, fn);
  locLock = run.catch(() => {});
  return run;
}
let actLock: Promise<unknown> = Promise.resolve();
function withActLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = actLock.then(fn, fn);
  actLock = run.catch(() => {});
  return run;
}

const MAX_LOC_QUEUE = 2000;

export const store = {
  async setSession(token: string, user: any, shop: any) {
    await Preferences.set({ key: "token", value: token });
    await setJSON("user", user);
    await setJSON("shop", shop);
  },
  async clearSession() {
    await Preferences.remove({ key: "token" });
    await Preferences.remove({ key: "user" });
  },
  user: () => getJSON<any>("user", null),
  shop: () => getJSON<any>("shop", null),
  bootstrap: () => getJSON<any>("bootstrap", null),
  setBootstrap: (b: any) => setJSON("bootstrap", b),

  // ── open sessions (deviceId -> {clientRef, startedAt, players, cust}) ──
  getLocalSessions: () => getJSON<Record<string, any>>("localSessions", {}),
  setLocalSessions: (m: Record<string, any>) => setJSON("localSessions", m),

  // ── worker shift (online/offline). Defaults to online. ──
  async getShift(): Promise<boolean> {
    const v = (await Preferences.get({ key: "shift" })).value;
    return v == null ? true : v === "1";
  },
  setShift: (on: boolean) => Preferences.set({ key: "shift", value: on ? "1" : "0" }),

  // ── location queue (mutex-guarded) ──
  pendingLocations: () => getJSON<any[]>("q_loc", []),
  async pushLocation(loc: any) {
    await withLocLock(async () => {
      const q = await getJSON<any[]>("q_loc", []);
      q.push(loc);
      // keep the queue bounded (e.g. days offline)
      await setJSON("q_loc", q.slice(-MAX_LOC_QUEUE));
    });
  },
  // remove the first `n` pings (those just confirmed sent)
  async dropLocations(n: number) {
    if (n <= 0) return;
    await withLocLock(async () => {
      const q = await getJSON<any[]>("q_loc", []);
      await setJSON("q_loc", q.slice(n));
    });
  },

  // ── action queue (mutex-guarded) ──
  // Unbounded on purpose: actions carry money/session records, so a long offline
  // stretch must accumulate rather than silently drop. The drain (see ./sync)
  // sends them in body-bounded chunks, so the queue stays sendable however large.
  pendingActions: () => getJSON<any[]>("q_act", []),
  async pushAction(a: any) {
    await withActLock(async () => {
      const q = await getJSON<any[]>("q_act", []);
      q.push(a);
      await setJSON("q_act", q);
    });
  },
  // Drop the actions the server just acked, re-reading the live queue inside the
  // lock so an action pushed mid-drain isn't lost. Idempotent: unknown/empty refs
  // are no-ops, so a chunked/retried drain is always safe.
  async removeActions(refs: string[]) {
    if (!refs.length) return;
    await withActLock(async () => {
      const drop = new Set(refs);
      const q = await getJSON<any[]>("q_act", []);
      await setJSON("q_act", q.filter((a) => !drop.has(a.clientRef)));
    });
  },
};
