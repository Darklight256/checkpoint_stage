"use client";
import { useState } from "react";
import {
  Box,
  Form,
  Stats,
  Tabs,
  Empty,
  Row,
  date,
  money,
  fa,
  useApi,
} from "./common";

function Overview({ summary: s }: { summary: Row }) {
  return (
    <>
      <Stats
        items={{
          "ردیف بازی": fa(
            s.sheets.reduce((n: number, x: Row) => n + x.count, 0),
          ),
          "جمع ستون‌های پرداختی": money(
            s.sheets.reduce((n: number, x: Row) => n + x.total, 0),
          ),
          "شماره همراه متمایز با قالب معتبر": fa(s.phoneCount),
          "کنسول ثبت‌شده": fa(s.consoles),
          "نصب بازی روی کنسول": fa(s.installations),
          پیشنهاد: fa(s.suggestions),
        }}
      />
      <div className="grid gap-3 md:grid-cols-2">
        {s.sheets.map((v: Row) => (
          <div
            key={v.title}
            className="rounded-xl border border-border p-3 space-y-1"
          >
            <h3 className="font-bold">
              {v.title} • {v.unit}
            </h3>
            <p>
              {fa(v.count)} ردیف • {money(v.total)}
            </p>
            <p>
              تاریخ معتبر {fa(v.explicitDates)} • پرداخت خالی {fa(v.missing)} •
              پرداخت صفر {fa(v.zeros)}
            </p>
            {v.tenfold.length > 0 && (
              <p className="text-warning">
                پرداخت ده‌برابر در ردیف {v.tenfold.map(fa).join("، ")}
              </p>
            )}
            {v.unassigned > 0 && <p>ردیف جدا از بازی‌ها {fa(v.unassigned)}</p>}
          </div>
        ))}
      </div>
      <p>
        {s.controlMatched
          ? "جمع برگه حساب با پرداخت‌های برگه قدیمی برابر است."
          : "جمع برگه حساب به بررسی نیاز دارد."}{" "}
        جمع‌های کنترلی فقط برای تطبیق‌اند.
      </p>
    </>
  );
}
const persian = (s: string) => s.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) & 15))
    .trim();
export function Archive() {
  const [id, select] = useState(""),
    [tab, choose] = useState(""),
    [search, query] = useState(""),
    [issue, flag] = useState(""),
    [page, move] = useState(0),
    [pending, preview] = useState<Row>();
  const { v, send, status } = useApi(
    false,
    "section=archive&id=" + encodeURIComponent(id),
  );
  if (!v) return status;
  const sheets: Row[] = [...(v.visits || []), ...(v.other || [])];
  const sheet = sheets.find((x) => x.title === tab) || sheets[0];
  const types = sheet?.unit
    ? Array.from(new Set<string>(sheet.rows.flatMap((r: Row) => r.issues)))
    : [];
  const rows: Row[] =
    sheet?.rows.filter(
      (r: Row) =>
        (!issue || r.issues?.includes(issue)) &&
        norm([r.line, ...(r.raw || r.cells)].join(" ")).includes(norm(search)),
    ) || [];
  const reset = () => {
    move(0);
    flag("");
    query("");
  };
  return (
    <div className="space-y-4">
      {status}
      <Box title="تطبیق سوابق پیشین">
        <p>
          هر نسخه جداست. مبلغ خام برگه قدیمی به ریال و برگه دوم به تومان است.
          هیچ‌یک از این ردیف‌ها به فروش، موجودی کیف، امتیاز یا تعداد دستگاه‌های
          فعال اضافه نمی‌شوند.
        </p>
        {v.versions.length > 1 && (
          <label>
            نسخه
            <select
              className="input"
              value={v.selected.id}
              onChange={(e) => {
                select(e.target.value);
                reset();
              }}
            >
              {v.versions.map((r: Row) => (
                <option key={r.id} value={r.id}>
                  {date(r.at)} • {r.id.slice(-8)}
                </option>
              ))}
            </select>
          </label>
        )}
        {v.summary ? <Overview summary={v.summary} /> : <Empty />}
        <details>
          <summary>افزودن خروجی اکسل شش‌برگه‌ای</summary>
          <p>
            فقط در محیط آزمایش. پس از پیش‌نمایش، نسخه فایل بارگذاری‌شده را بررسی
            کنید. نسخه‌ها با یکدیگر جمع نمی‌شوند.
          </p>
          <Form
            fields={{ file: ["پرونده اکسل", "", "file"] }}
            label="بررسی فایل"
            submit={(p) => {
              preview(undefined);
              send("previewArchive", p, (r) => preview({ ...r, file: p.file }));
            }}
          />
          {pending &&
            (pending.replay ? (
              <p>این نسخه قبلاً ثبت شده است.</p>
            ) : (
              <div className="space-y-3">
                <Overview summary={pending.summary} />
                <p>شناسه بررسی {pending.hash.slice(0, 12)}</p>
                <button
                  className="btn-primary"
                  onClick={() =>
                    send(
                      "stageArchive",
                      { file: pending.file, hash: pending.hash },
                      (r) => {
                        preview(undefined);
                        select("archive:" + r.hash);
                        choose("");
                        reset();
                      },
                    )
                  }
                >
                  ذخیره همین نسخه برای تطبیق
                </button>
              </div>
            ))}
        </details>
      </Box>
      {sheet && (
        <Box title="ردیف‌های منبع">
          <Tabs
            names={sheets.map((s) => s.title)}
            active={sheet.title}
            set={(x) => {
              choose(x);
              reset();
            }}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <label>
              جست‌وجو در برگه
              <input
                className="input w-full"
                value={search}
                onChange={(e) => {
                  query(e.target.value);
                  move(0);
                }}
              />
            </label>
            {sheet.unit && (
              <label>
                موارد نیازمند بررسی
                <select
                  className="input w-full"
                  value={issue}
                  onChange={(e) => {
                    flag(e.target.value);
                    move(0);
                  }}
                >
                  <option value="">همه ردیف‌ها</option>
                  {types.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {sheet.unit && (
            <p>
              زمان و کنسول مشابه می‌تواند مربوط به چند بازیکن باشد. شماره‌ها
              پوشیده‌اند. مبالغ خلاصه به تومان و مقادیر جزئیات به واحد اصلی
              برگه‌اند.
            </p>
          )}
          {sheet.unassigned?.map((r: Row) => (
            <p key={r.line}>
              ردیف {fa(r.line)} فاقد اطلاعات بازی است و در جمع نیامده است.{" "}
              {r.raw.slice(7).filter(Boolean).map(persian).join(" • ")}
            </p>
          ))}
          <div className="flex items-center justify-between gap-2">
            <button
              className="btn-secondary"
              disabled={!page}
              onClick={() => move(page - 1)}
            >
              قبلی
            </button>
            <span>
              {fa(rows.length)} ردیف • صفحه {fa(page + 1)}
            </span>
            <button
              className="btn-secondary"
              disabled={(page + 1) * 25 >= rows.length}
              onClick={() => move(page + 1)}
            >
              بعدی
            </button>
          </div>
          {!rows.length && <Empty />}
          {rows.slice(page * 25, page * 25 + 25).map((r) =>
            r.raw ? (
              <details key={r.line} className="border-t border-border py-2">
                <summary>
                  <b>
                    ردیف {fa(r.line)} • {r.raw[3] || "بدون کنسول"}
                  </b>{" "}
                  • {r.raw[1] || "بدون نام"} •{" "}
                  {r.paid == null ? "نامشخص" : money(r.paid)}{" "}
                  {r.match && "• شماره مشابه در پایگاه"}
                  <span className="block text-xs text-warning">
                    {r.issues.join(" • ")}
                  </span>
                </summary>
                <dl className="grid gap-2 grid-cols-2 sm:grid-cols-3">
                  {sheet.header.map(
                    (h: string, i: number) =>
                      r.raw[i] && (
                        <div key={i}>
                          <dt className="text-fg-muted">{h}</dt>
                          <dd>
                            <bdi>{persian(r.raw[i])}</bdi>
                          </dd>
                        </div>
                      ),
                  )}
                </dl>
              </details>
            ) : (
              <p key={r.line} className="border-t border-border py-2">
                <b>ردیف {fa(r.line)}</b> • {r.cells.filter(Boolean).join(" • ")}
              </p>
            ),
          )}
        </Box>
      )}
    </div>
  );
}
