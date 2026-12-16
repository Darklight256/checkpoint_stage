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

const toman = (rials: number) => money(rials / 10);
function CashOverview({ s }: { s: Row }) {
  return (
    <>
      <Stats
        items={{
          "تعداد گردش‌ها": fa(s.count),
          واریز: toman(s.received),
          پرداخت: toman(s.paid),
          "مانده پایانی": toman(s.closing),
          "تاریخ ناقص یا خالی": fa(s.incomplete),
          "کسری از تومان": fa(s.fractional),
        }}
      />
      <p>
        مانده‌های انتقالی و جمع‌ها جدا کنترل شدند. هر پرداخت لزوماً هزینه نیست و
        هر واریز هم درآمد نیست. گردش‌ها تا تطبیق با نرم‌افزار وارد دفتر مالی
        نمی‌شوند.
      </p>
      <details>
        <summary>خلاصه دوره‌ها و مانده‌ها • تومان</summary>
        {s.monthly.map((x: Row) => (
          <div className="py-2 border-t border-border" key={x.title}>
            <b>
              {x.title} • {fa(x.count)} ردیف
            </b>
            <p>
              ابتدا {toman(x.opening)} • واریز {toman(x.received)} • پرداخت{" "}
              {toman(x.paid)} • پایان {toman(x.closing)}
            </p>
          </div>
        ))}
      </details>
    </>
  );
}
function Overview({ summary: s }: { summary: Row }) {
  if (s.cashbook) return <CashOverview s={s} />;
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
          ...(s.matchedPhones != null
            ? {
                "شماره مشترک با نرم‌افزار": fa(s.matchedPhones),
                "ردیف با شماره مشترک": fa(s.matchedRows),
              }
            : {}),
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
  const [active, set] = useState("بازی‌ها");
  return (
    <div className="space-y-4">
      <Tabs
        names={["بازی‌ها", "دفتر دریافت و پرداخت", "تطبیق نرم‌افزار"]}
        active={active}
        set={set}
      />
      {active === "تطبیق نرم‌افزار" ? (
        <DatabaseReview />
      ) : (
        <Records key={active} cash={active !== "بازی‌ها"} />
      )}
    </div>
  );
}
function Records({ cash }: { cash: boolean }) {
  const [id, select] = useState(""),
    [tab, choose] = useState(""),
    [search, query] = useState(""),
    [issue, flag] = useState(""),
    [page, move] = useState(0),
    [pending, preview] = useState<Row>();
  const { v, send, status } = useApi(
    false,
    "section=archive&book=" +
      (cash ? "cash" : "games") +
      "&id=" +
      encodeURIComponent(id),
  );
  if (!v) return status;
  const sheets: Row[] = cash
    ? (v.sheets || [])
        .map((s: Row) => ({ ...s, title: s.summary.title }))
        .reverse()
    : [...(v.visits || []), ...(v.other || [])];
  const sheet = sheets.find((x) => x.title === tab) || sheets[0];
  const types =
    sheet && (sheet.unit || cash)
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
        {cash ? (
          <p>
            در دفتر قدیمی واحد ستون‌ها بر اساس انطباق مانده با افتتاحیه ریالی
            ماه بعد، ریال در نظر گرفته شده است. خلاصه‌ها به تومان و مقادیر
            جزئیات به واحد اصلی هستند.
          </p>
        ) : (
          <p>
            هر نسخه جداست. مبلغ خام برگه قدیمی به ریال و برگه دوم به تومان است.
            هیچ‌یک از این ردیف‌ها به فروش، موجودی کیف، امتیاز یا تعداد
            دستگاه‌های فعال اضافه نمی‌شوند.
          </p>
        )}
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
          <summary>
            {cash
              ? "افزودن خروجی اکسل دفتر مالی"
              : "افزودن خروجی اکسل شش‌برگه‌ای"}
          </summary>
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
            (Boolean(pending.summary.cashbook) !== cash ? (
              <p>
                پرونده را در بخش {cash ? "بازی‌ها" : "دفتر دریافت و پرداخت"}{" "}
                انتخاب کنید.
              </p>
            ) : pending.replay ? (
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
            {(cash || sheet.unit) && (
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
          {cash && (
            <>
              <Stats
                items={{
                  "مانده ابتدا": toman(sheet.summary.opening),
                  "مانده پایان": toman(sheet.summary.closing),
                  "ردیف کنترلی": fa(sheet.controls.length),
                  "واریز در انتخاب": toman(
                    rows.reduce((n, r) => n + r.incoming, 0),
                  ),
                  "پرداخت در انتخاب": toman(
                    rows.reduce((n, r) => n + r.out, 0),
                  ),
                }}
              />
              {!!sheet.controls.length && (
                <details>
                  <summary>مانده انتقالی و جمع منبع</summary>
                  {sheet.controls.map((r: Row) => (
                    <p key={r.line}>
                      ردیف {fa(r.line)} • {r.raw[1] || r.raw[0]} • مانده{" "}
                      {toman(r.recorded)}
                    </p>
                  ))}
                </details>
              )}
            </>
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
                  {cash ? (
                    <>
                      <b>
                        ردیف {fa(r.line)} • {r.title}
                      </b>{" "}
                      • {persian(r.date) || "بدون تاریخ"} •{" "}
                      {r.out ? "پرداخت" : "واریز"} {toman(r.out || r.incoming)}
                    </>
                  ) : (
                    <>
                      <b>
                        ردیف {fa(r.line)} • {r.raw[3] || "بدون کنسول"}
                      </b>{" "}
                      • {r.raw[1] || "بدون نام"} •{" "}
                      {r.paid == null ? "نامشخص" : money(r.paid)}{" "}
                    </>
                  )}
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

function DatabaseReview() {
  const { v, status } = useApi(false, "section=archive&book=database");
  if (!v) return status;
  return (
    <>
      <Box title="تطبیق فاکتورهای بدون سند فروش نسخه دوم">
        {status}
        {v.start && (
          <p>
            بازه شروع بازی‌ها از {date(v.start)} تا {date(v.end)}
          </p>
        )}
        <Stats
          items={{
            "مشتریان نرم‌افزار": fa(v.customers),
            "دستگاه فعال": fa(v.stations),
            فاکتور: fa(v.count),
            "تسویه با پرداخت منطبق": fa(v.verified),
            "مبلغ تسویه‌شده": money(v.paid),
            "مانده فاکتورهای باز": money(v.remaining),
            "هزینه فاقد سند متناظر": fa(v.expenses),
            "اختلاف تعداد بازیکن": fa(v.mismatched.length),
          }}
        />
        <p>
          مانده باز از وضعیت فاکتور و مبالغ ثبت‌شده در نرم‌افزار به دست می‌آید.
          این مبلغ به بازیکنان نسبت داده نشده است. سوابق برگه‌ها جدا هستند.
        </p>
      </Box>
      {["unpaid", "mismatched", "other"].map((k, i) => (
        <Box
          key={k}
          title={
            [
              "فاکتورهای باز",
              "تفاوت تعداد بازیکنان و افراد ثبت‌شده",
              "سایر موارد بررسی",
            ][i] +
            " • " +
            fa(v[k].length)
          }
        >
          {v[k].length === 0 ? (
            <Empty />
          ) : (
            <div className="max-h-96 overflow-auto">
              {v[k].map((r: Row) => (
                <a
                  className="block border-b border-border py-3"
                  key={r.id}
                  href={"/sessions/" + encodeURIComponent(r.session)}
                >
                  <bdi>{r.code}</bdi> • {date(r.start)} •{" "}
                  {k === "mismatched"
                    ? fa(r.playerCount) + " نفر ثبت‌شده از " + fa(r.expected)
                    : money(k === "unpaid" ? r.remaining : r.amount)}
                </a>
              ))}
            </div>
          )}
        </Box>
      ))}
    </>
  );
}
