import { get, set, keys, del, update } from "idb-keyval";
import { API_BASE, getToken } from "./api";
import { store } from "./store";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
const esc = (x: unknown) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const money = (n: number) =>
  n == null ? "نامشخص" : n.toLocaleString("fa-IR") + " تومان";
const labels: Record<string, string> = {
  pending: "منتظر بررسی",
  approved: "در انتظار واریز",
  rejected: "رد شده",
  returned: "برای اصلاح",
  canceled: "لغو",
  paid: "انجام شده",
  withdraw: "برداشت",
  expense: "خرید",
  fund: "شارژ",
  commission: "پاداش",
  advance: "مساعده",
  permission: "مجوز خرید",
  used: "استفاده شده",
};
export async function remote(payload?: any) {
  const token = await getToken();
  if (!token) throw Error("ورود لازم است");
  const res = await fetch(API_BASE + "/api/v2", {
    method: payload ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const out = await res.json();
  if (!res.ok) throw Error(out.error || "ارسال ناموفق");
  return out;
}
async function secret(owner: string) {
  const key = "key:" + owner;
  let value = await get<CryptoKey>(key);
  if (!value) {
    value = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    const candidate = value;
    await update<CryptoKey>(key, (old) => old ?? candidate);
    value = await get<CryptoKey>(key);
    if (!value) throw new Error("کلید ذخیره پیش‌نویس در دسترس نیست");
  }
  return value;
}
export async function saveDraft(owner: string, payload: any) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await secret(owner),
    new TextEncoder().encode(JSON.stringify(payload)),
  );
  await set("draft:" + owner + ":" + payload.key, { iv, bytes });
}
const drafts = async (owner: string) =>
  (await keys()).filter((k) => String(k).startsWith("draft:" + owner + ":"));
let flushing = false;
export async function syncDrafts() {
  if (flushing) return;
  flushing = true;
  try {
    const owner = (await store.user())?.id;
    if (!owner) return;
    for (const key of await drafts(owner)) {
      const { iv, bytes } = await get(key);
      const buf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        await secret(owner),
        bytes,
      );
      if ((await store.user())?.id !== owner) return;
      await remote(JSON.parse(new TextDecoder().decode(buf)));
      await del(key);
    }
  } finally {
    flushing = false;
  }
}
export async function walletPage(reservations = false, quick = false) {
  const el = document.getElementById("screen")!,
    owner = (await store.user())?.id;
  el.innerHTML = '<div class="pad">در حال دریافت…</div>';
  const data = await remote().catch(() => null);
  if (!el.isConnected) return;
  if (reservations) {
    el.innerHTML =
      '<div class="pad"><h2>رزروهای پیش رو</h2>' +
      (data?.reservations
        ?.map(
          (r: any) =>
            '<p class="card">' +
            esc(r.device.label) +
            " • " +
            new Date(r.scheduledFor).toLocaleString("fa-IR", {
              timeZone: "Asia/Tehran",
            }) +
            " • " +
            Number(r.durationMinutes).toLocaleString("fa-IR") +
            " دقیقه</p>",
        )
        .join("") || (data ? "رزروی نیست" : "اتصال را بررسی کنید")) +
      "</div>";
    return;
  }
  const w = data?.slip,
    count = (await drafts(owner)).length;
  const fields: Record<string, number> = w
    ? {
        "پایه قرارداد": w.contract,
        "کارکرد موقت": w.earned,
        "پورسانت احتمالی": w.estimate?.amount,
        "پاداش مصوب": w.bonus,
        "بازپرداخت خرید": w.reimburse,
        واریزی: w.paid,
        مسدود: w.held,
        "قابل برداشت": w.available,
        تنخواه: w.petty,
      }
    : {};
  el.innerHTML = `<div class="pad">
 <h2>کیف پول</h2>
 <p role="status" id="notice">${count.toLocaleString("fa-IR")} پیش‌نویس رمزگذاری‌شده در صف</p>
 <button class="btn ghost" id="retry">ارسال دوباره و تازه‌سازی</button>
 <details class="card mt" ${quick ? "open" : ""}><summary>ثبت هزینه</summary>
 <form id="purchase"><label>مبلغ به تومان<input name="amount" class="input" inputmode="numeric" required></label>
 <label>دسته<select class="input" name="category"><option value="other">سایر</option><option value="inventory">بوفه</option><option value="asset">دارایی</option><option value="repairs">تعمیر</option><option value="utility">قبوض</option></select></label>
 <label>مجوز خرید<select name="permission" class="input"><option value="">بدون مجوز</option>${(
   data?.requests || []
 )
   .filter((r: any) => r.kind === "permission" && r.state === "approved")
   .map(
     (r: any) =>
       '<option value="' +
       esc(r.id) +
       '">' +
       esc(JSON.parse(r.details).note) +
       " • " +
       money(r.amount) +
       "</option>",
   )
   .join("")}</select></label>
 <label>محل پرداخت<select name="source" class="input"><option value="personal">شخصی</option><option value="petty">تنخواه</option><option value="mixed">ترکیبی</option></select></label>
 <label hidden id="split">سهم تنخواه<input class="input" name="petty" value="0" inputmode="numeric"></label>
 <button type="button" class="btn ghost" id="picture">تصویر رسید</button>
 <label>شرح اختیاری<input class="input" name="note"></label>
 <button class="btn primary big">ذخیره هزینه</button>${w ? '<button type="button" class="btn ghost" id="permit">فقط درخواست مجوز پیش از خرید</button>' : ""}</form></details>
 ${
   !w
     ? "<p>مانده در دسترس نیست. درخواست برداشت به اینترنت نیاز دارد.</p>"
     : `
 <h3>فیش <bdi dir="ltr">${esc(w.key).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)])}</bdi></h3>
 ${Object.entries(fields)
   .map(
     ([k, n]) => '<p class="row between">' + k + "<b>" + money(n) + "</b></p>",
   )
   .join("")}
 <details><summary>جزئیات محاسبه و گردش</summary>${w.jd.toLocaleString("fa-IR")} روز از ${w.days.toLocaleString("fa-IR")} • ${w.estimate?.parts.map(money).join(" + ") || "مبنا تعیین نشده"}
 ${w.entries.map((l: any) => "<p>" + esc(l.entry.reason) + " • " + money(Math.abs(l.amount)) + "</p>").join("")}</details>
 ${w.countDue ? "<p>شمارش هفتگی تنخواه لازم است.</p>" : ""}
 <details class="card mt"><summary>شمارش تنخواه</summary><form id="pettyCount"><label>مبلغ واقعی (تومان)<input name="actual" inputmode="numeric" class="input" required></label><label>علت مغایرت<input name="note" class="input"></label><button class="btn primary">ثبت شمارش</button></form></details>
 <form class="card mt" id="withdraw"><label>برداشت به ${esc(w.destination || "مقصد نامشخص")}<input class="input" inputmode="numeric" name="amount" placeholder="مبلغ به تومان" required></label><input class="input" name="note" placeholder="یادداشت اختیاری"><button class="btn primary big">تأیید برداشت</button></form>
 <button class="btn ghost mt" id="fund">درخواست شارژ تنخواه</button>
 ${data.orders?.length ? "<h3>درخواست‌های سالن</h3>" + data.orders.map((d: any) => '<div class="card mt">' + esc(JSON.parse(d.data).station || "") + " " + esc(JSON.parse(d.data).title) + '<button class="btn ghost" data-finish="' + esc(d.id) + '">تأیید و انجام</button></div>').join("") : ""}
 <h3>سوابق درخواست</h3>${data.requests
   .map((r: any) => {
     const d = JSON.parse(r.details);
     const last = data.decisions
       .filter((x: any) => x.kind === "decision")
       .map((x: any) => JSON.parse(x.data))
       .find((x: any) => x.request === r.id);
     return (
       '<div class="card mt">' +
       labels[r.kind] +
       " • " +
       money(r.amount) +
       " • " +
       labels[r.state] +
       (last?.reason ? "<p>" + esc(last.reason) + "</p>" : "") +
       (r.kind === "expense" && r.state === "returned"
         ? '<form data-revise="' +
           esc(r.id) +
           '"><label>شرح اصلاح<input name="note" class="input" required></label><button type="button" class="btn ghost">رسید جایگزین</button><button class="btn primary">ارسال اصلاحیه</button></form>'
         : "") +
       [d.image, d.proof]
         .filter(Boolean)
         .map(
           (id) =>
             '<button class="btn ghost" data-proof="' +
             esc(id) +
             '">رسید</button>',
         )
         .join("") +
       (r.state === "pending"
         ? '<button class="btn ghost" data-cancel="' +
           esc(r.id) +
           '">لغو</button>'
         : "") +
       "</div>"
     );
   })
   .join("")}`
 }
 </div>`;
  const notice = (msg: string) => {
    const n = el.querySelector("#notice")!;
    n.textContent = msg;
    n.scrollIntoView();
  };
  const retry = async () => {
    try {
      await syncDrafts();
      await walletPage();
    } catch (e) {
      notice(
        "در صف • " +
          (e instanceof TypeError ? "اتصال قطع است" : (e as Error).message),
      );
    }
  };
  el.querySelector<HTMLButtonElement>("#retry")!.onclick = retry;
  const purchase = el.querySelector<HTMLFormElement>("#purchase")!;
  purchase
    .querySelector("select[name=source]")!
    .addEventListener("change", () => {
      el.querySelector<HTMLElement>("#split")!.hidden =
        purchase.source.value !== "mixed";
    });
  let image: string | undefined;
  const capture = async (target: HTMLElement) => {
    try {
      const photo = await Camera.getPhoto({
        quality: 55,
        width: 1100,
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Prompt,
      });
      if (!photo.dataUrl || photo.dataUrl.length > 2500000) {
        notice("تصویر بزرگ است");
        return;
      }
      target.textContent = "رسید پیوست شد";
      return photo.dataUrl;
    } catch {
      notice("تصویر ثبت نشد");
    }
  };
  el.querySelector<HTMLButtonElement>("#picture")!.onclick = async (e) => {
    image = (await capture(e.target as HTMLElement)) ?? image;
  };
  const key = crypto.randomUUID();
  purchase.onsubmit = async (e) => {
    e.preventDefault();
    const p = Object.fromEntries(new FormData(purchase));
    const petty =
      p.source === "petty" ? p.amount : p.source === "mixed" ? p.petty : "0";
    const n = (v: unknown) =>
      Number(
        String(v)
          .replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) & 15))
          .replace(/[,٬]/g, ""),
      );
    if (
      !Number.isSafeInteger(n(p.amount)) ||
      n(p.amount) <= 0 ||
      !Number.isSafeInteger(n(petty)) ||
      n(petty) < 0 ||
      n(petty) > n(p.amount) ||
      (p.source === "mixed" && (!n(petty) || n(petty) === n(p.amount)))
    )
      return notice("مبلغ یا سهم تنخواه اشتباه است");
    const btn = purchase.querySelector<HTMLButtonElement>("button.primary")!;
    btn.disabled = true;
    try {
      await saveDraft(owner, { ...p, action: "expense", petty, image, key });
      await retry();
    } catch {
      btn.disabled = false;
      notice("ذخیره انجام نشد");
    }
  };
  if (!w) return;
  let pending = false;
  const attempts = new Map<string, string>();
  const send = async (p: any) => {
    if (pending) return;
    pending = true;
    const payload = JSON.stringify(p);
    if (!attempts.has(payload)) attempts.set(payload, crypto.randomUUID());
    try {
      await remote({ ...p, key: attempts.get(payload) });
      await walletPage();
    } catch (e) {
      notice(
        e instanceof TypeError ? "اتصال را بررسی کنید" : (e as Error).message,
      );
    } finally {
      pending = false;
    }
  };
  el.querySelectorAll<HTMLFormElement>("form[data-revise]").forEach((form) => {
    let replacement: string | undefined;
    const row = data.requests.find((r: any) => r.id === form.dataset.revise);
    const photo = form.querySelector<HTMLButtonElement>(
      'button[type="button"]',
    )!;
    photo.onclick = async () => {
      replacement = (await capture(photo)) ?? replacement;
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      send({
        action: "resubmit",
        id: row.id,
        version: row.version,
        note: new FormData(form).get("note"),
        image: replacement,
      });
    };
  });
  el.querySelector<HTMLButtonElement>("#permit")!.onclick = () =>
    send({
      action: "permission",
      amount: purchase.amount.value,
      category: purchase.category.value,
      note: purchase.note.value,
    });
  el.querySelectorAll<HTMLButtonElement>("[data-finish]").forEach(
    (b) =>
      (b.onclick = () => {
        const row = data.orders.find((x: any) => x.id === b.dataset.finish);
        send({
          id: row.id,
          version: row.version,
          action: row.kind === "order" ? "order" : "finish",
        });
      }),
  );
  const formCount = el.querySelector<HTMLFormElement>("#pettyCount")!;
  formCount.onsubmit = (e) => {
    e.preventDefault();
    send({
      ...Object.fromEntries(new FormData(formCount)),
      action: "pettyCount",
    });
  };
  const f = el.querySelector<HTMLFormElement>("#withdraw")!;
  f.onsubmit = (e) => {
    e.preventDefault();
    send({ ...Object.fromEntries(new FormData(f)), action: "withdraw" });
  };
  el.querySelector<HTMLButtonElement>("#fund")!.onclick = () =>
    send({ action: "fund" });
  el.querySelectorAll<HTMLButtonElement>("[data-cancel]").forEach(
    (b) =>
      (b.onclick = () =>
        send({
          action: "cancel",
          id: b.dataset.cancel,
          version: data.requests.find((r: any) => r.id === b.dataset.cancel)
            .version,
        })),
  );
  el.querySelectorAll<HTMLButtonElement>("[data-proof]").forEach(
    (b) =>
      (b.onclick = async () => {
        const res = await fetch(
          API_BASE + "/api/v2?receipt=" + encodeURIComponent(b.dataset.proof!),
          { headers: { Authorization: "Bearer " + (await getToken()) } },
        );
        if (!res.ok) return notice("رسید در دسترس نیست");
        const img = new Image();
        img.style.width = "100%";
        img.onload = () => URL.revokeObjectURL(img.src);
        img.src = URL.createObjectURL(await res.blob());
        b.replaceWith(img);
      }),
  );
}
