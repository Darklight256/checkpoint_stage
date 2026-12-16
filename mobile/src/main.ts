import {syncDrafts,walletPage,remote} from "./wallet"
import { Network } from "@capacitor/network";
import { Device } from "@capacitor/device";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import {
  apiLogin, apiLogout, apiBootstrap, apiSendLocations, apiSync, apiInvoices, apiEndSession, apiPay,
  apiCreateCustomer, apiSendLink, getToken, UnauthorizedError,
} from "./api";
import { store } from "./store";
import { startTracking, stopTracking, setAuthHandler } from "./location";
import { drainActions } from "./sync";
import { estimateSessionTotal } from "./pricing";

const localBuild=(import.meta as ImportMeta & {env:Record<string,string>}).env.VITE_CHECKPOINT_LOCAL==="1"
const app = document.getElementById("app")!;
let online = true;
let view: "devices" | "wallet" | "reservations" | "invoices" = "devices";
let localSessions: Record<string, any> = {}; // deviceId -> {clientRef, startedAt, players, cust, tariffId}
let syncTimer: ReturnType<typeof setInterval> | null = null;
let refreshTimer: ReturnType<typeof setInterval> | null = null;
let loggedOut = false;
let locationDenied = false; // location permission not granted ("always" required)

// Location is ALWAYS tracked while logged in (no on/off toggle). Each fix uploads
// immediately so the manager sees it as live as possible.
function onLocation() {
  updatePendingBadge();
  if (online) flushAll();
}

// Keep any single offline action well under the server's 8MB sync-body cap so a
// big receipt photo can never make an action permanently unsendable.
const MAX_PROOF_CHARS = 1_000_000;
const LOC_CHUNK = 500;
const ACT_MAX = 100;
const ACT_MAX_BYTES = 6_000_000;

const uid = () => "c_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
const faDigits = (s: string | number) => String(s).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[+d]);
const toman = (n: number) => faDigits(new Intl.NumberFormat("en-US").format(Math.round(n || 0))) + " تومان";
const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ───────────────────────── boot ─────────────────────────
async function boot() {
  localSessions = await store.getLocalSessions();
  const status = await Network.getStatus();
  online = status.connected;
  Network.addListener("networkStatusChange", (s) => {
    online = s.connected;
    if (online) flushAll();
    render();
  });
  // Location permission gate: re-render whenever the grant state changes.
  setAuthHandler((denied) => {
    if (locationDenied === denied) return;
    locationDenied = denied;
    render();
  });

  const token = await getToken();
  if (!token) return renderLogin();

  loggedOut = false;
  if(!localBuild)await startTracking(onLocation);
  refreshBootstrap();
  startSyncLoop();
  startRefreshLoop();
  render();
}

async function saveLocal() {
  await store.setLocalSessions(localSessions);
}

// ───────────────────────── login ─────────────────────────
function renderLogin(message?: string) {
  app.innerHTML = `
    <div class="screen center">
      <div class="logo">C</div>
      <h1>چک‌پوینت کارمند</h1>
      <p class="muted">${localBuild?"نسخه آزمایشی محلی • ورود با حساب آزمایشی کارمند":"برای ثبت موقعیت و کار آفلاین وارد شوید"}</p>
      <input id="u" class="input" placeholder="نام کاربری" autocapitalize="off" />
      <input id="p" class="input" type="password" placeholder="رمز عبور" />
      <button id="go" class="btn primary big">ورود</button>
      <div id="err" class="err">${message ?? ""}</div>
    </div>`;
  document.getElementById("go")!.addEventListener("click", doLogin);
}

async function doLogin() {
  const u = (document.getElementById("u") as HTMLInputElement).value.trim();
  const p = (document.getElementById("p") as HTMLInputElement).value;
  const err = document.getElementById("err")!;
  if (!u || !p) { err.textContent = "نام کاربری و رمز را وارد کنید"; return; }
  err.textContent = "در حال ورود...";
  let device = "android";
  try { const info = await Device.getInfo(); device = `${info.manufacturer} ${info.model}`; } catch {}
  const r = await apiLogin(u, p, device);
  if (r.error === "rate_limited") { err.textContent = "تلاش بیش از حد. چند دقیقه صبر کنید."; return; }
  if (r.error === "network") { err.textContent = "اتصال اینترنت برقرار نیست"; return; }
  if (!r.ok || !r.token) { err.textContent = "نام کاربری یا رمز اشتباه است"; return; }
  loggedOut = false;
  await store.setSession(r.token, r.user, r.shop);
  if(!localBuild)await startTracking(onLocation);
  await refreshBootstrap();
  startSyncLoop();
  startRefreshLoop();
  render();
}

async function refreshBootstrap() {
  try {
    const b = await apiBootstrap();
    if (b?.ok) await store.setBootstrap(b);
    if(view!=="wallet")render();
  } catch (e) {
    if (e instanceof UnauthorizedError) return forceReLogin();
    /* offline — use cached */
  }
}

async function forceReLogin() {
  if (loggedOut) return;
  loggedOut = true;
  stopSyncLoop();
  stopRefreshLoop();
  await stopTracking();
  await apiLogout();
  await store.clearSession();
  renderLogin("نشست شما منقضی شده، دوباره وارد شوید");
}

// ───────────────────────── shell + nav ─────────────────────────
const modalOpen = () => !!document.getElementById("modal")?.innerHTML;

async function render() {
  const token = await getToken();
  if (!token) return renderLogin();
  // Hard gate: the app is usable only when location is granted ("Allow all the time").
  if (locationDenied) return renderGate();
  // Never tear down an open bottom-sheet (protects the in-progress payment flow
  // from the 5s auto-refresh / network events).
  if (modalOpen()) return;

  const user = await store.user();
  const boot = await store.bootstrap();
  const locN = (await store.pendingLocations()).length;
  const actN = (await store.pendingActions()).length;

  const pending = locN + actN;
  app.innerHTML = `
    <div class="topbar">
      <div class="row">
        <div class="logo sm">C</div>
        <div><b>${esc(user?.fullName ?? "کارمند")}</b><div class="muted xs">${esc(boot?.shop?.name ?? "")}</div></div>
      </div>
      <div class="row gap">
        ${pending > 0 ? `<button id="sync" class="btn ghost xs">⟳ ${faDigits(pending)}</button>` : ""}
        <button id="logout" class="btn ghost xs">خروج</button>
      </div>
    </div>

    ${!online && pending > 0 ? `<div class="status warn"><span>بدون اینترنت — داده‌ها ذخیره و خودکار ارسال می‌شوند</span></div>` : ""}

    <div id="screen"></div>
    <div id="modal"></div>

    <nav class="tabbar">
      <button class="tab ${view === "devices" ? "active" : ""}" data-view="devices">🎮<span>سالن</span></button>
      <button class="tab ${view==="reservations"?"active":""}" data-view="reservations">📅<span>رزروها</span></button>
      <button class="tab ${view==="wallet"?"active":""}" data-view="wallet">💳<span>کیف پول</span></button>
      <button class="tab ${view === "invoices" ? "active" : ""}" data-view="invoices">☰<span>بیشتر</span></button>
    </nav>`;

  document.getElementById("logout")!.addEventListener("click", logout);
  document.getElementById("sync")?.addEventListener("click", () => flushAll(true));
  document.querySelectorAll<HTMLElement>(".tab").forEach((t) =>
    t.addEventListener("click", () => { view = t.dataset.view as any; render(); }));

  if (view === "devices") renderDevices(boot);
  else if(view==="invoices")renderInvoices();else walletPage(view==="reservations");
}

// Blocking screen shown when location isn't granted — the app requires it.
function renderGate() {
  app.innerHTML = `
    <div class="screen center">
      <div style="font-size:44px">📍</div>
      <h1>دسترسی موقعیت لازم است</h1>
      <p class="muted">برای استفاده از برنامه باید دسترسی موقعیت روی «همیشه / Allow all the time» تنظیم شود تا مدیر بتواند حضور شما را ببیند.</p>
      <p class="muted xs">تنظیمات گوشی → برنامه‌ها → چک‌پوینت کارمند → مجوزها → موقعیت → «همیشه»</p>
      <button id="retry" class="btn primary big">تلاش مجدد</button>
    </div>`;
  document.getElementById("retry")!.addEventListener("click", async () => {
    locationDenied = false;
    await stopTracking();
    if(!localBuild)await startTracking(onLocation);
    render();
  });
}

// ───────────────────────── devices screen ─────────────────────────
function renderDevices(boot: any) {
  const devices = boot?.devices ?? [];
  const tariffs = boot?.tariffs ?? [];
  const screen = document.getElementById("screen")!;
  screen.innerHTML = `
    <button class="btn ghost mt" id="quick">＋ ثبت هزینه</button>
    <div class="grid">
      ${devices.map((d: any) => deviceCard({...d,status:boot.activeSessions?.find((x:any)=>x.deviceId===d.id)?.status||d.status})).join("") || `<div class="muted center pad">دستگاهی در حافظه نیست. یک‌بار آنلاین شوید.</div>`}
    </div>
    <div class="hint">📍 موقعیت شما در پس‌زمینه ثبت می‌شود (حتی با بستن برنامه). برای دریافت آنلاین و پیامک، اینترنت لازم است.</div>
    <input type="hidden" id="tariffs" value='${esc(JSON.stringify(tariffs))}' />`;

  screen.querySelector<HTMLButtonElement>("#quick")!.onclick=()=>{view="wallet";render().then(()=>walletPage(false,true))};
  screen.querySelectorAll<HTMLElement>("[data-start]").forEach((el) =>
    el.addEventListener("click", () => openStart(el.dataset.start!)));
  screen.querySelectorAll<HTMLElement>("[data-end]").forEach((el) =>
    el.addEventListener("click", () => openEnd(el.dataset.end!)));
}

function deviceCard(d: any) {
  const mine = localSessions[d.id];
  const state=d.status==="paused"?"paused":mine?"active":d.status
  const label:Record<string,string>={free:"آزاد",reserved:"رزرو",paused:"توقف",active:"مشغول",in_use:"مشغول",out_of_service:"خارج از سرویس"}
  return `
    <div class="card ${mine ? "busy" : ""}">
      <div class="row between">
        <div class="row">
          <div class="chip" style="background:${esc(d.color)}">${esc(d.label)}</div>
          <div><b>${esc(d.name)}</b><span class="station ${esc(state)}">${label[state]||"نامشخص"}</span><div class="muted xs">${d.category === "vip" ? "VIP" : "عادی"}</div></div>
        </div>
      </div>
      ${mine
        ? `<div class="muted xs mt">شروع: ${faDigits(new Date(mine.startedAt).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" }))}${mine.players ? " — " + faDigits(mine.players) + " نفر" : ""}</div>
           <button class="btn success big mt" data-end="${esc(d.id)}">پایان و دریافت وجه</button>`
        : state!=="free"?"":`<button class="btn primary big mt" data-start="${esc(d.id)}">شروع بازی</button>`}
    </div>`;
}

// ───────────────────────── invoices screen ─────────────────────────
let invoiceFilter = "";
async function renderInvoices() {
  const screen = document.getElementById("screen")!;
  // Try fresh from server; fall back to a cached copy when offline.
  let invoices: any[] = [];
  let stale = false;
  try {
    const r = await apiInvoices(invoiceFilter);
    invoices = r.invoices ?? [];
    await store.setBootstrap({ ...(await store.bootstrap()), _invoices: invoices });
  } catch (e) {
    if (e instanceof UnauthorizedError) return forceReLogin();
    invoices = (await store.bootstrap())?._invoices ?? [];
    stale = true;
  }

  const chip = (k: string, label: string) =>
    `<button class="seg ${invoiceFilter === k ? "active" : ""}" data-f="${k}">${label}</button>`;

  screen.innerHTML = `
    <div class="row gap" style="padding:12px 16px 4px">
      ${chip("", "همه")}${chip("unpaid", "پرداخت‌نشده")}${chip("paid", "پرداخت‌شده")}
    </div>
    ${stale ? `<div class="hint" style="padding-top:0">آفلاین — آخرین فهرست ذخیره‌شده نمایش داده می‌شود.</div>` : ""}
    <div style="padding:8px 16px 16px">
      ${invoices.length
        ? invoices.map((inv) => invoiceRow(inv)).join("")
        : `<div class="muted center pad">🧾<div class="mt">فاکتوری یافت نشد</div></div>`}
    </div>`;

  screen.querySelectorAll<HTMLElement>(".seg").forEach((b) =>
    b.addEventListener("click", () => { invoiceFilter = b.dataset.f!; renderInvoices(); }));
  screen.querySelectorAll<HTMLElement>("[data-pay]").forEach((b) =>
    b.addEventListener("click", () => openInvoicePay(JSON.parse(decodeURIComponent(b.dataset.pay!)))));
}

const STATUS_FA: Record<string, string> = { paid: "پرداخت‌شده", partial: "نیمه‌پرداخت", unpaid: "پرداخت‌نشده", refunded: "بازگشت" };
const STATUS_CLS: Record<string, string> = { paid: "success", partial: "warn", unpaid: "danger", refunded: "muted" };

function invoiceRow(inv: any) {
  const remaining = Math.max(0, inv.totalAmount - (inv.depositApplied||0) - inv.paidAmount);
  const dev = inv.session?.device;
  const payable = inv.status !== "paid";
  const ctx = encodeURIComponent(JSON.stringify({
    invoiceId: inv.id, invoiceCode: inv.code, sessionClientRef: inv.session?.clientRef,
    remaining, total: inv.totalAmount, deviceName: dev?.name, players: [],
  }));
  return `
    <div class="card" style="margin-bottom:8px">
      <div class="row between">
        <div class="row">
          ${dev ? `<div class="chip" style="background:${esc(dev.color)}">${esc(dev.label)}</div>` : ""}
          <div>
            <b class="mono">${esc(inv.code)}</b>
            <div class="muted xs">${esc(dev?.name ?? "")} — ${faDigits(new Date(inv.createdAt).toLocaleDateString("fa-IR"))}</div>
          </div>
        </div>
        <div style="text-align:left">
          <div><b>${toman(inv.totalAmount)}</b></div>
          <span class="pill ${STATUS_CLS[inv.status] ?? "muted"}">${STATUS_FA[inv.status] ?? inv.status}</span>
        </div>
      </div>
      ${payable
        ? `<button class="btn primary big mt" data-pay="${ctx}">دریافت وجه${remaining ? " — " + toman(remaining) : ""}</button>`
        : ""}
    </div>`;
}

// ───────────────────────── customer picker (custom, no native datalist) ─────────────────────────
type Picked = { id: string | null; name: string; phone: string };

// Inline searchable customer picker: a text field + a results list rendered BELOW
// it (not a native <datalist>, which popped over the keyboard and blocked typing),
// plus an "add new customer" mini-form. Calls onPick for each chosen/added customer.
function mountCustomerPicker(mount: HTMLElement, customers: any[], onPick: (p: Picked) => void) {
  mount.innerHTML = `
    <input class="input cp-search" placeholder="جستجوی نام یا شماره مشتری..." autocapitalize="off" autocomplete="off" />
    <div class="cp-results"></div>
    <div class="cp-new" style="display:none">
      <div class="row gap" style="margin-top:6px">
        <input class="input cp-name" placeholder="نام مشتری جدید" />
        <input class="input cp-phone" placeholder="موبایل (اختیاری)" inputmode="numeric" style="max-width:150px" />
      </div>
      <button type="button" class="btn primary cp-add mt">➕ افزودن مشتری</button>
    </div>`;
  const search = mount.querySelector(".cp-search") as HTMLInputElement;
  const results = mount.querySelector(".cp-results") as HTMLElement;
  const newBox = mount.querySelector(".cp-new") as HTMLElement;
  const nameI = mount.querySelector(".cp-name") as HTMLInputElement;
  const phoneI = mount.querySelector(".cp-phone") as HTMLInputElement;

  function renderResults() {
    const q = search.value.trim().toLowerCase();
    const matches = (q ? customers.filter((c) => c.fullName.toLowerCase().includes(q) || String(c.phone ?? "").includes(q)) : customers).slice(0, 6);
    results.innerHTML = matches.map((c) =>
      `<div class="custrow" data-id="${esc(c.id)}" data-name="${esc(c.fullName)}" data-phone="${esc(c.phone ?? "")}"><b>${esc(c.fullName)}</b>${c.phone ? ` <span class="muted xs">${esc(c.phone)}</span>` : ""}</div>`).join("");
    const exact = customers.some((c) => c.fullName.toLowerCase() === q);
    newBox.style.display = q && !exact ? "block" : "none";
    if (q && !exact) nameI.value = search.value.trim();
    results.querySelectorAll<HTMLElement>(".custrow").forEach((r) =>
      r.addEventListener("click", () => { onPick({ id: r.dataset.id!, name: r.dataset.name!, phone: r.dataset.phone || "" }); search.value = ""; renderResults(); }));
  }
  search.addEventListener("input", renderResults);
  mount.querySelector(".cp-add")!.addEventListener("click", () => {
    const name = nameI.value.trim();
    if (!name) return;
    onPick({ id: null, name, phone: phoneI.value.trim() });
    search.value = ""; nameI.value = ""; phoneI.value = ""; renderResults();
  });
  renderResults();
}

// ───────────────────────── start session ─────────────────────────
async function openStart(deviceId: string) {
  const boot = await store.bootstrap();
  const customers: any[] = boot?.customers ?? [];
  const tariffs = JSON.parse((document.getElementById("tariffs") as HTMLInputElement)?.value || "[]");
  const def = tariffs.find((t: any) => t.isDefault) ?? tariffs[0];
  const players: Picked[] = [];

  modal(`
    <h3>شروع بازی</h3>
    <label>تعرفه</label>
    <select id="t" class="input">${tariffs.map((t: any) => `<option value="${esc(t.id)}" ${t.id === def?.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
    <label>تعداد بازیکن</label>
    <input id="n" class="input" type="number" value="1" min="1" inputmode="numeric" />
    <label>بازیکنان (اختیاری برای مهمان)</label>
    <div id="chips" class="row gap" style="flex-wrap:wrap;margin-bottom:6px"></div>
    <div id="picker"></div>
    <div id="serr" class="err"></div>
    <div class="row gap mt">
      <button id="cancel" class="btn ghost">انصراف</button>
      <button id="ok" class="btn primary grow" disabled style="opacity:.5">شروع</button>
    </div>`,
    async () => {

      const tariffId = (document.getElementById("t") as HTMLInputElement).value;
      const count = Math.max(players.length, +(document.getElementById("n") as HTMLInputElement).value || players.length);
      const clientRef = uid();
      const startedAt = new Date().toISOString();
      await store.pushAction({
        type: "session_start", clientRef, deviceId, tariffId, numberOfPlayers: count,
        customerIds: players.filter((p) => p.id).map((p) => p.id),
        newCustomers: players.filter((p) => !p.id).map((p) => ({ name: p.name, phone: p.phone || undefined })),
        startedAt,
      });
      localSessions[deviceId] = {
        clientRef, startedAt, players: count, tariffId, deviceId,
        cust: players[0]?.name, customerId: players[0]?.id ?? null, phone: players[0]?.phone || null,
      };
      await saveLocal();
      closeModal();
      flushAll();
      render();
    });

  const sheet = document.querySelector(".sheet")!;
  const chips = sheet.querySelector("#chips") as HTMLElement;
  const okBtn = sheet.querySelector("#ok") as HTMLButtonElement;
  const countI = sheet.querySelector("#n") as HTMLInputElement;
  function renderChips() {
    chips.innerHTML = players.length
      ? players.map((p, i) => `<button type="button" class="btn seg active pchip" data-i="${i}">${esc(p.name)}${p.id ? "" : " (جدید)"} ✕</button>`).join("")
      : `<span class="muted xs">هنوز مشتری‌ای اضافه نشده</span>`;
    chips.querySelectorAll<HTMLElement>(".pchip").forEach((b) =>
      b.addEventListener("click", () => { players.splice(+b.dataset.i!, 1); renderChips(); }));
    okBtn.disabled = false;
    okBtn.style.opacity = "1";
    if (players.length && +countI.value < players.length) countI.value = String(players.length);
  }
  mountCustomerPicker(sheet.querySelector("#picker") as HTMLElement, customers, (p) => {
    if (p.id && players.some((x) => x.id === p.id)) return; // no duplicate existing customer
    players.push(p);
    countI.value = String(Math.max(players.length, +countI.value || 0));
    renderChips();
  });
  renderChips();
}

// ───────────────────────── end session → payment ─────────────────────────
async function openEnd(deviceId: string) {
  const mine = localSessions[deviceId];
  if (!mine) return;
  const boot = await store.bootstrap();

  if (online) {
    // End server-side for the authoritative total, then collect.
    const loading = sheetLoading("در حال محاسبه صورتحساب...");
    try {
      const r = await apiEndSession({ sessionClientRef: mine.clientRef });
      if (r?.ok && r.invoice) {
        delete localSessions[deviceId];
        await saveLocal();
        // paymentSheet replaces the loading modal in place (don't render() here,
        // or it would wipe the modal we're about to open).
        await paymentSheet({
          online: true,
          invoiceId: r.invoice.id,
          invoiceCode: r.invoice.code,
          remaining: r.invoice.remaining,
          total: r.invoice.totalAmount,
          deviceName: r.invoice.deviceName,
          players: r.players ?? [],
        });
        return;
      }
      loading.close();
    } catch (e) {
      loading.close();
      if (e instanceof UnauthorizedError) return forceReLogin();
      /* fall through to offline estimate */
    }
  }

  // Offline (or the online end failed): estimate the total and queue.
  const tariff = (boot?.tariffs ?? []).find((t: any) => t.id === mine.tariffId) ?? (boot?.tariffs ?? [])[0];
  const device = (boot?.devices ?? []).find((d: any) => d.id === deviceId);
  const estimate = tariff
    ? estimateSessionTotal({ startedAt: mine.startedAt, numberOfPlayers: mine.players, deviceCategory: device?.category, tariff })
    : 0;
  paymentSheet({
    online: false,
    sessionClientRef: mine.clientRef,
    endDeviceId: deviceId,
    remaining: estimate,
    total: estimate,
    estimate: true,
    deviceName: device?.name,
    players: mine.cust ? [{ id: null, name: mine.cust, phone: null, walletBalance: 0 }] : [],
  });
}

// Pay an existing (already-ended) invoice from the فاکتورها screen.
function openInvoicePay(ctx: any) {
  paymentSheet({
    online,
    invoiceId: ctx.invoiceId,
    invoiceCode: ctx.invoiceCode,
    sessionClientRef: ctx.sessionClientRef,
    remaining: ctx.remaining,
    total: ctx.total,
    deviceName: ctx.deviceName,
    players: ctx.players ?? [],
  });
}

// ───────────────────────── payment sheet (web-like) ─────────────────────────
interface PaySheetCtx {
  online: boolean;
  invoiceId?: string;
  invoiceCode?: string;
  sessionClientRef?: string;
  endDeviceId?: string; // present only for an offline session-end
  remaining: number;
  total: number;
  estimate?: boolean;
  deviceName?: string;
  players: { id: string | null; name: string; phone: string | null; walletBalance: number }[];
}

const METHODS = [
  { id: "cash", label: "نقدی", icon: "💵", onlineOnly: false },
  { id: "transfer", label: "کارت‌به‌کارت", icon: "🏦", onlineOnly: false },
  { id: "pos", label: "کارتخوان", icon: "💳", onlineOnly: true },
  { id: "online", label: "لینک آنلاین", icon: "🌐", onlineOnly: true },
  { id: "wallet", label: "کیف پول", icon: "👛", onlineOnly: true },
];

async function paymentSheet(ctx: PaySheetCtx) {
  const boot = await store.bootstrap();
  const cards: any[] = boot?.cards ?? [];
  let method = "cash";
  let proof: string | null = null;
  let customerId: string | null = null;

  const cardsHtml = cards.length
    ? cards.map((c) => `<div class="cardrow"><b class="mono">${faDigits(String(c.cardNumber).replace(/(.{4})/g, "$1 ").trim())}</b><span class="muted xs">${esc(c.holderName)}${c.bank ? " — " + esc(c.bank) : ""}</span></div>`).join("")
    : `<div class="muted xs">کارتی ثبت نشده.</div>`;

  const playerChips = ctx.players.length
    ? `<div class="muted xs mb">افراد این میز (برای انتخاب پرداخت‌کننده):</div>
       <div class="row gap" style="flex-wrap:wrap">${ctx.players.map((p, i) =>
        `<button type="button" class="btn seg pchip" data-cid="${esc(p.id ?? "")}" data-i="${i}">${esc(p.name)}${p.id ? "" : " (مهمان)"}</button>`).join("")}</div>`
    : "";

  modal(`
    <h3>دریافت وجه${ctx.deviceName ? " — " + esc(ctx.deviceName) : ""}</h3>
    <div class="cards-box" style="display:flex;justify-content:space-between;align-items:center">
      <span class="muted xs">${ctx.estimate ? "مبلغ تخمینی" : "مبلغ قابل پرداخت"}</span>
      <b style="font-size:18px">${toman(ctx.remaining)}</b>
    </div>
    ${ctx.estimate ? `<div class="hint" style="padding:6px 0 0">برآورد آفلاین؛ مبلغ نهایی پس از اتصال توسط سرور محاسبه می‌شود.</div>` : ""}

    ${boot?.v2&&ctx.invoiceId&&ctx.online?`<details class="card mt"><summary>تسویه باشگاه</summary>
      <label>کد یک‌بار مصرف<input class="input" id="member"></label>
      <label>شناسه مزیت زمانی یا تخفیف (اختیاری)<input class="input" id="benefitId"></label>
      <label id="teamLabel" hidden><input type="checkbox" id="teamSplit"> تأیید حضور بازیکنان و تقسیم مساوی تیم</label>
      <button id="quote" class="btn ghost">استعلام</button><div id="benefit" role="status"></div>
      <label>سکه به تومان<input class="input" id="promo" value="0" inputmode="numeric"></label>
      <label>اعتبار نقدی<input class="input" id="principal" value="0" inputmode="numeric"></label>
      <label>مبلغ نقد دریافتی<input class="input" id="received" inputmode="numeric"></label>
      <button class="btn success" id="settle" disabled>تأیید پرداخت باشگاه</button></details>`:""}
    <label>روش پرداخت</label>
    <div class="row gap" style="flex-wrap:wrap">
      ${METHODS.filter(m=>!boot?.v2||m.id!=="wallet").map((m) => {
        const disabled = m.onlineOnly && !ctx.online;
        return `<button type="button" class="btn seg mbtn ${m.id === "cash" ? "active" : ""}" data-m="${m.id}" ${disabled ? "disabled style='opacity:.4'" : ""}>${m.icon} ${m.label}</button>`;
      }).join("")}
    </div>

    ${playerChips}

    <label>مشتری (برای کیف پول لازم است)</label>
    <div id="paysel" class="muted xs mb"></div>
    <div id="paypicker"></div>

    <div id="cards" class="cards-box" style="display:none"><div class="muted xs mb">واریز به یکی از کارت‌های زیر:</div>${cardsHtml}</div>

    <div id="amtwrap" style="display:none">
      <label>مبلغ (تومان)</label>
      <input id="amt" class="input" type="number" inputmode="numeric" value="${Math.round(ctx.remaining) || ""}" />
    </div>

    <div id="cashnote" class="hint" style="padding:8px 0 0">نقدی: کل مبلغ به‌صورت پرداخت‌شده ثبت می‌شود.</div>

    <label>توضیح (اختیاری)</label>
    <textarea id="cmt" class="input" rows="2" placeholder="توضیح پرداخت..."></textarea>
    <button id="photo" class="btn ghost">📷 افزودن تصویر رسید</button>
    <div id="thumb"></div>

    <div id="payerr" class="err"></div>
    <div class="row gap mt">
      <button id="cancel" class="btn ghost">انصراف</button>
      <button id="ok" class="btn success grow">ثبت پرداخت</button>
    </div>`,
    () => submitPayment(ctx, () => method, () => customerId, () => proof));

  const sheet = document.querySelector(".sheet")!;
  const benefit=sheet.querySelector<HTMLElement>("#benefit")
  if(benefit){
    const value=(id:string)=>sheet.querySelector<HTMLInputElement>("#"+id)!.value
    const settle=sheet.querySelector<HTMLButtonElement>("#settle")!
    const quote=sheet.querySelector<HTMLButtonElement>("#quote")!
    quote.onclick=async()=>{
      settle.disabled=true
      const input={token:value("member"),invoiceId:ctx.invoiceId,benefit:value("benefitId")}
      const team=sheet.querySelector<HTMLInputElement>("#teamSplit")!
      team.checked=false;team.disabled=true
      try{
        const {value:q}=await remote({...input,key:uid(),action:"quote"})
        benefit.textContent=q.tier+" • سقف سکه "+toman(q.limit)+" • اعتبار "+toman(q.credit)+" • مانده "+toman(q.due)
        sheet.querySelector<HTMLElement>("#teamLabel")!.hidden=!q.group
        team.disabled=!q.group
        if(q.group)benefit.textContent+=" • "+q.group.title+" • "+faDigits(q.group.count)+" نفر"
        sheet.querySelector<HTMLInputElement>("#received")!.value=String(q.due)
        const key=uid()
        settle.disabled=false
        settle.onclick=async()=>{
          settle.disabled=true
          try{
            await remote({...input,action:"settle",team:!team.disabled&&team.checked,hash:q.hash,promo:value("promo"),paid:value("principal"),cash:value("received"),key})
            closeModal();await refreshBootstrap()
          }catch(e){benefit.textContent=e instanceof TypeError?"اتصال قطع است":(e as Error).message;settle.disabled=false}
        }
      }catch(e){benefit.textContent=e instanceof TypeError?"اتصال قطع است":(e as Error).message}
    }
    sheet.querySelectorAll("#benefitId,#member").forEach(field=>field.addEventListener("input",()=>{settle.disabled=true}))
  }
  const setMethod = (m: string) => {
    method = m;
    sheet.querySelectorAll(".mbtn").forEach((x) => x.classList.toggle("active", (x as HTMLElement).dataset.m === m));
    (sheet.querySelector("#cards") as HTMLElement).style.display = m === "transfer" ? "block" : "none";
    (sheet.querySelector("#amtwrap") as HTMLElement).style.display = m === "cash" ? "none" : "block";
    (sheet.querySelector("#cashnote") as HTMLElement).style.display = m === "cash" ? "block" : "none";
  };
  sheet.querySelectorAll<HTMLElement>(".mbtn").forEach((b) =>
    b.addEventListener("click", () => { if (!b.hasAttribute("disabled")) setMethod(b.dataset.m!); }));
  const paysel = sheet.querySelector("#paysel") as HTMLElement;
  const showSel = (name: string | null) => { paysel.textContent = name ? `پرداخت‌کننده: ${name}` : ""; };
  sheet.querySelectorAll<HTMLElement>(".pchip").forEach((b) =>
    b.addEventListener("click", () => {
      customerId = b.dataset.cid || null;
      showSel(ctx.players[+b.dataset.i!]?.name ?? null);
      sheet.querySelectorAll(".pchip").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
    }));
  // searchable picker (existing or add-new; new customers are created online to get an id)
  mountCustomerPicker(sheet.querySelector("#paypicker") as HTMLElement, boot?.customers ?? [], async (p) => {
    if (p.id) { customerId = p.id; showSel(p.name); return; }
    if (ctx.online) {
      try {
        const r = await apiCreateCustomer(p.name, p.phone || undefined);
        if (r?.ok) { customerId = r.customer.id; showSel(r.customer.fullName); (boot?.customers ?? []).push(r.customer); return; }
      } catch { /* fall through */ }
    }
    customerId = null;
    showSel(p.name + " (ثبت‌نشده)");
  });
  sheet.querySelector("#photo")!.addEventListener("click", async () => {
    try {
      const img = await Camera.getPhoto({ quality: 40, resultType: CameraResultType.DataUrl, source: CameraSource.Prompt, width: 900 });
      let url = img.dataUrl ?? null;
      if (url && url.length > MAX_PROOF_CHARS) { url = null; alert("عکس خیلی بزرگ است. نزدیک‌تر عکس بگیرید."); }
      proof = url;
      (sheet.querySelector("#thumb") as HTMLElement).innerHTML = proof ? `<img class="thumb" src="${proof}" />` : "";
    } catch { /* cancelled */ }
  });
}

async function submitPayment(
  ctx: PaySheetCtx,
  getMethod: () => string,
  getCustomer: () => string | null,
  getProof: () => string | null,
) {
  const method = getMethod();
  const customerId = getCustomer();
  const proof = getProof();
  const sheet = document.querySelector(".sheet");
  const err = sheet?.querySelector("#payerr") as HTMLElement | null;
  const amount = method === "cash" ? ctx.remaining : Math.round(+((sheet?.querySelector("#amt") as HTMLInputElement)?.value) || 0);
  const comment = (sheet?.querySelector("#cmt") as HTMLTextAreaElement)?.value.trim() || "";
  const fullPayment = method === "cash";

  if (method === "wallet" && !customerId) { if (err) err.textContent = "برای کیف پول، مشتری را انتخاب کنید"; return; }
  if (!fullPayment && amount <= 0) { if (err) err.textContent = "مبلغ را وارد کنید"; return; }
  if (method === "transfer" && !proof && !comment) { if (err) err.textContent = "برای کارت‌به‌کارت، تصویر رسید یا توضیح لازم است"; return; }

  const okBtn = sheet?.querySelector("#ok") as HTMLButtonElement | null;
  if (okBtn) { okBtn.disabled = true; okBtn.textContent = "در حال ثبت..."; }

  const payload: Record<string, unknown> = {
    clientRef: uid(), method, fullPayment, amount: fullPayment ? undefined : amount,
    customerId: customerId || undefined, comment: comment || undefined, proofImage: proof || undefined,
  };

  try {
    if (ctx.online) {
      // POS/online/cash/transfer/wallet all go through the online endpoint.
      const body = { ...payload, invoiceId: ctx.invoiceId, invoiceCode: ctx.invoiceCode, sessionClientRef: ctx.sessionClientRef };
      const r = await apiPay(body);
      if (!r?.ok) { if (err) err.textContent = r?.error ?? "پرداخت ناموفق بود"; resetOk(okBtn); return; }
      if (r.link) { showLink(r.link, ctx); return; }
      closeModal();
      if (view === "invoices") renderInvoices(); else render();
      flushAll();
      return;
    }

    // Offline: POS/online aren't possible; queue cash/transfer/wallet.
    if (method === "pos" || method === "online") { if (err) err.textContent = "این روش به اینترنت نیاز دارد"; resetOk(okBtn); return; }
    if (ctx.sessionClientRef && ctx.endDeviceId) {
      // session-end + payment in one queued action
      await store.pushAction({ type: "session_end", clientRef: uid(), sessionClientRef: ctx.sessionClientRef, endedAt: new Date().toISOString(), payment: payload });
      delete localSessions[ctx.endDeviceId];
      await saveLocal();
    } else {
      await store.pushAction({ type: "payment", ...payload, invoiceCode: ctx.invoiceCode, sessionClientRef: ctx.sessionClientRef });
    }
    closeModal();
    if (view === "invoices") renderInvoices(); else render();
    flushAll();
  } catch (e) {
    if (e instanceof UnauthorizedError) return forceReLogin();
    if (err) err.textContent = "خطا در ثبت پرداخت";
    resetOk(okBtn);
  }
}
function resetOk(btn: HTMLButtonElement | null) { if (btn) { btn.disabled = false; btn.textContent = "ثبت پرداخت"; } }

function showLink(link: string, ctx: PaySheetCtx) {
  const sheet = document.querySelector(".sheet");
  if (!sheet) return;
  const defaultPhone = ctx.players.find((p) => p.phone)?.phone ?? "";
  sheet.innerHTML = `
    <h3>لینک پرداخت آنلاین</h3>
    <div class="cards-box mono" style="word-break:break-all;direction:ltr;text-align:left;font-size:12px">${esc(link)}</div>
    <button id="copy" class="btn ghost mt">کپی لینک</button>

    <label>ارسال پیامک به مشتری</label>
    <div class="row gap">
      <input id="lphone" class="input" inputmode="numeric" placeholder="09xxxxxxxxx" value="${esc(defaultPhone)}" style="direction:ltr;text-align:left" />
      <button id="sms" class="btn primary">📱 ارسال</button>
    </div>
    <div id="smsmsg" class="xs mt"></div>

    <a class="btn ghost big mt" href="https://wa.me/${defaultPhone ? "98" + defaultPhone.replace(/^0/, "") : ""}?text=${encodeURIComponent("لینک پرداخت: " + link)}" target="_blank" rel="noopener">ارسال با واتساپ</a>
    <button id="done" class="btn ghost mt">بستن</button>`;
  sheet.querySelector("#copy")!.addEventListener("click", () => { navigator.clipboard?.writeText(link); (sheet.querySelector("#copy") as HTMLElement).textContent = "کپی شد ✓"; });
  sheet.querySelector("#sms")!.addEventListener("click", async () => {
    const phone = (sheet.querySelector("#lphone") as HTMLInputElement).value.trim();
    const msg = sheet.querySelector("#smsmsg") as HTMLElement;
    if (!phone) { msg.textContent = "شماره موبایل را وارد کنید"; msg.style.color = "var(--danger)"; return; }
    if (!ctx.invoiceId) { msg.textContent = "فاکتور نامشخص است"; msg.style.color = "var(--danger)"; return; }
    msg.textContent = "در حال ارسال..."; msg.style.color = "var(--muted)";
    try {
      const r = await apiSendLink({ invoiceId: ctx.invoiceId, link, amount: ctx.remaining, phone });
      msg.textContent = r?.ok ? "✓ پیامک ارسال شد" : (r?.error === "MISSING_API_KEY" ? "کاوه‌نگار در تنظیمات پیکربندی نشده" : "ارسال ناموفق بود");
      msg.style.color = r?.ok ? "var(--success)" : "var(--danger)";
    } catch { msg.textContent = "خطا در ارسال پیامک"; msg.style.color = "var(--danger)"; }
  });
  sheet.querySelector("#done")!.addEventListener("click", () => { closeModal(); render(); });
}

function sheetLoading(text: string) {
  const m = document.getElementById("modal")!;
  m.innerHTML = `<div class="overlay"><div class="sheet center"><div class="muted">${esc(text)}</div></div></div>`;
  return { close: () => { if (m.querySelector(".center")) m.innerHTML = ""; } };
}

// ───────────────────────── sync ─────────────────────────
let syncing = false;
async function flushAll(manual = false) {
  if (!online || syncing || loggedOut) return;
  syncing = true;
  try {
    await syncDrafts().catch(()=>{});
    await flushLocations();
    await flushActions();
  } catch (e) {
    if (e instanceof UnauthorizedError) { await forceReLogin(); return; }
  } finally {
    syncing = false;
    if (manual && !loggedOut) refreshBootstrap();
    updatePendingBadge();
  }
}

async function flushLocations() {
  for (let guard = 0; guard < 20; guard++) {
    const all = await store.pendingLocations();
    if (!all.length) return;
    const batch = all.slice(0, LOC_CHUNK);
    await apiSendLocations(batch);
    await store.dropLocations(batch.length);
    if (all.length <= LOC_CHUNK) return;
  }
}

async function flushActions() {
  await drainActions({
    getActions: () => store.pendingActions(),
    removeAcked: (refs) => store.removeActions(refs),
    sync: (chunk) => apiSync(chunk),
    maxCount: ACT_MAX,
    maxBytes: ACT_MAX_BYTES,
  });
}

function startSyncLoop() {
  if (syncTimer) return;
  syncTimer = setInterval(() => { if (online) flushAll(); }, 30000);
}
function stopSyncLoop() {
  if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
}

// Pull fresh data every 5s so the screen stays current. refreshBootstrap still
// fetches+caches while a bottom-sheet is open, but render() no-ops in that case,
// so an in-progress payment is never interrupted.
let refreshing = false;
function startRefreshLoop() {
  if (refreshTimer) return;
  refreshTimer = setInterval(async () => {
    if (!online || loggedOut || locationDenied || refreshing) return;
    refreshing = true;
    try { await refreshBootstrap(); } finally { refreshing = false; }
  }, 5000);
}
function stopRefreshLoop() {
  if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
}

async function updatePendingBadge() {
  const btn = document.getElementById("sync");
  if (!btn) return;
  const n = (await store.pendingLocations()).length + (await store.pendingActions()).length;
  btn.textContent = `⟳ ${faDigits(n)}`;
}

async function logout() {
  if (!confirm("از حساب خارج می‌شوید؟ موقعیت دیگر ثبت نمی‌شود.")) return;
  loggedOut = true;
  stopSyncLoop();
  stopRefreshLoop();
  await stopTracking();
  await apiLogout();
  await store.clearSession();
  renderLogin();
}

// ───────────────────────── helpers ─────────────────────────
function modal(html: string, onOk: () => void) {
  const m = document.getElementById("modal")!;
  m.innerHTML = `<div class="overlay"><div class="sheet">${html}</div></div>`;
  document.getElementById("cancel")?.addEventListener("click", closeModal);
  document.getElementById("ok")?.addEventListener("click", onOk);
}
function closeModal() { document.getElementById("modal")!.innerHTML = ""; }

boot();
