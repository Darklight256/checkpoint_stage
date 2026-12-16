"use client";
import { useEffect, useState, useRef, ReactNode, FormEvent } from "react";
export type Row = Record<string, any>;
export const info = (d?: Row) => JSON.parse(d?.data || "{}");
export const fa = (v: number) =>
  Number(v).toLocaleString("fa-IR", { maximumFractionDigits: 3 });
export const money = (n: number) => fa(n) + " تومان";
export const date = (v: string | Date) =>
  new Date(v).toLocaleDateString("fa-IR", { timeZone: "Asia/Tehran" });
export const states: Row = {
  corrected: "اصلاح شد",
  active: "فعال",
  pending: "در انتظار",
  approved: "آماده پرداخت",
  paid: "پرداخت شد",
  rejected: "رد شده",
  returned: "نیاز به اصلاح",
  canceled: "لغو شده",
  fulfilled: "تحویل شد",
  paused: "متوقف",
  review: "نیاز به بررسی",
  refunded: "برگشت",
  free: "آزاد",
  reserved: "رزرو",
  in_use: "مشغول",
  out_of_service: "خارج از سرویس",
  withdraw: "برداشت",
  expense: "هزینه",
  fund: "شارژ تنخواه",
  commission: "پاداش",
  advance: "مساعده",
  permission: "مجوز خرید",
  used: "استفاده شده",
  void: "باطل",
};
export const ver = (r: Row) => ({ id: r.id, version: r.version });
export function Box({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="card p-4 sm:p-5 space-y-3 min-w-0 break-words">
      <h2 className="font-bold">{title}</h2>
      {children}
    </section>
  );
}
export function Stats({ items }: { items: Row }) {
  return (
    <dl className="grid gap-2 grid-cols-2 lg:grid-cols-3">
      {Object.entries(items).map(([k, v]) => (
        <div key={k} className="rounded-xl bg-bg-subtle p-3 break-words">
          <dt className="text-xs text-fg-muted">{k}</dt>
          <dd className="mt-1 font-bold">{v ?? "نامشخص"}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Tabs({
  names,
  active,
  set,
}: {
  names: string[];
  active: string;
  set: (v: string) => void;
}) {
  return (
    <nav className="flex flex-wrap gap-2">
      {names.map((n) => (
        <button
          key={n}
          type="button"
          className={n === active ? "btn-primary" : "btn-secondary"}
          aria-pressed={n === active}
          onClick={() => set(n)}
        >
          {n}
        </button>
      ))}
    </nav>
  );
}
export function useApi(member = false, filter = "") {
  const url = "/api/v2?" + (member ? "member=1&" : "") + filter;
  const [v, set] = useState<Row>(),
    [msg, say] = useState(""),
    [busy, wait] = useState(false);
  const key = useRef({ body: "", key: "" });
  async function load() {
    try {
      const res = await fetch(url, { cache: "no-store" }),
        x = await res.json();
      if (!res.ok) {
        say(x.error || "بازه و ورودی‌ها را بررسی کنید.");
        return;
      }
      set(x);
    } catch {
      say("اطلاعات در دسترس نیست. اتصال و ورود را بررسی کنید.");
    }
  }
  useEffect(() => {
    say("");
    load();
  }, [url]);
  async function send(action: string, p: Row = {}, done?: (r: any) => void) {
    if (busy) return;
    wait(true);
    say("");
    const body = JSON.stringify({ ...p, action });
    if (key.current.body !== body)
      key.current = { body, key: crypto.randomUUID() };
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...p, action, key: key.current.key }),
      });
      const r = await res.json();
      if (!res.ok) {
        say(r.error);
        return;
      }
      key.current.body = "";
      done?.(r.value);
      say("انجام شد");
      if (!["quote", "qr", "station", "preview", "ask"].includes(action))
        await load();
    } catch {
      say("ارتباط قطع شد. دوباره تلاش کنید.");
    } finally {
      wait(false);
    }
  }
  const status = (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-1 z-20 rounded-lg bg-bg-card text-sm text-brand"
    >
      {busy ? "در حال ثبت…" : msg || (!v ? "در حال دریافت…" : "")}
      {msg && msg !== "انجام شد" && (
        <button
          className="btn-ghost"
          onClick={() => {
            say("");
            load();
          }}
        >
          تلاش دوباره
        </button>
      )}
    </div>
  );
  return { v, send, status, busy, load };
}
export type Send = ReturnType<typeof useApi>["send"];
type Field =
  string | [string, any?, (Row | "file" | "check" | "area" | "optional")?];
export function Form({
  fields,
  submit,
  label,
  children,
}: {
  fields: Record<string, Field>;
  submit: (p: Row) => void;
  label: string;
  children?: ReactNode;
}) {
  const [err, set] = useState("");
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    set("");
    const f = new FormData(e.currentTarget),
      out: Row = {};
    for (const [k, val] of f.entries()) {
      if (typeof val === "string") out[k] = val;
      else if (val.size) {
        if (val.size > 2000000) {
          set("حجم پرونده باید کمتر از دو مگابایت باشد");
          return;
        }
        out[k] = await new Promise((resolve) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.readAsDataURL(val);
        });
      }
    }
    for (const [k, v] of Object.entries(fields))
      if (Array.isArray(v) && v[2] === "check") out[k] = f.has(k);
    submit(out);
  }
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={onSubmit}>
      {Object.entries(fields).map(([k, f]) => {
        const [name, value, type] = typeof f === "string" ? [f] : f;
        const props = {
          name: k,
          defaultValue: value,
          className: "input w-full min-w-0",
          required: type !== "optional",
        };
        return (
          <label key={k} className="block space-y-1 text-sm min-w-0">
            <span>{name}</span>
            {type === "check" ? (
              <input
                className="mx-2"
                type="checkbox"
                name={k}
                defaultChecked={value}
              />
            ) : type === "file" ? (
              <input
                className="block w-full"
                type="file"
                name={k}
                accept={k === "file" ? ".csv,.xlsx" : "image/jpeg,image/png"}
              />
            ) : type === "area" || k === "players" ? (
              <textarea {...props} />
            ) : typeof type === "object" ? (
              <select {...props}>
                {Object.entries(type).map(([id, t]) => (
                  <option key={id} value={id}>
                    {t}
                  </option>
                ))}
              </select>
            ) : (
              <input {...props} />
            )}
          </label>
        );
      })}
      {children}
      {err && <p role="alert">{err}</p>}
      <button className="btn-primary self-end">{label}</button>
    </form>
  );
}
export function Empty() {
  return <p className="text-sm text-fg-muted">هنوز موردی ثبت نشده است.</p>;
}
