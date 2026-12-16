"use client";
import { useState } from "react";
import {
  Box,
  Form,
  Stats,
  Tabs,
  Empty,
  Row,
  info,
  date,
  money,
  fa,
  ver,
  useApi,
} from "./common";
import { QR } from "./Club";
const options = (s: string) =>
  Object.fromEntries(s.split("|").map((x) => [x, x]));
const categories = options(
  "سرمایه|برداشت|دارایی|ودیعه|وام|بازپرداخت وام|اجاره|قبوض|تعمیر|تبلیغ|اشتراک|سایر|حقوق|بهره|مالیات|موجودی|رویداد|فروش دیگر|فروش اشتراک|مصرف اشتراک",
);
const labels: Row = {
  bank: "بانک",
  cash: "صندوق",
  petty: "تنخواه",
  reserve: "تنخواه رزرو",
  pay: "پرداختنی کارمند",
  held: "مسدود",
  reward: "هزینه پاداش",
  asset: "دارایی",
  inventory: "موجودی",
  capital: "سرمایه",
  owner: "مالک",
  draw: "برداشت",
  opening: "افتتاحیه",
  paid: "اعتبار نقدی",
  promo: "سکه",
  rewardExpired: "انقضای پاداش",
  redemption: "مصرف جایزه",
  accumulated: "استهلاک انباشته",
  deposit: "بیعانه",
  sales: "فروش",
  game: "بازی",
  buffet: "بوفه",
  event: "رویداد",
  deferred: "تعهد",
  expense: "هزینه",
  payroll: "حقوق",
  commission: "پاداش",
  other: "سایر",
  rent: "اجاره",
  interest: "بهره",
  tax: "مالیات",
  marketing: "تبلیغ",
  repairs: "تعمیر",
  utility: "قبوض",
  subscription: "اشتراک",
  vendor: "پرداختنی",
  loan: "وام",
  depositAsset: "ودیعه",
  depreciation: "استهلاک",
  cogs: "بهای تمام‌شده",
  clearing: "واسط",
  advance: "مساعده",
  disposal: "واگذاری",
};
const percent = (n: number | null) =>
  n == null ? "نامشخص" : fa(n * 100) + "٪";
export function Finance() {
  const [tab, set] = useState("صورت مالی"),
    [query, filter] = useState(""),
    [batch, preview] = useState<Row>(),
    [msg, say] = useState("");
  const { v, send, status } = useApi(false, "section=finance&" + query);
  if (!v) return status;
  return (
    <div className="space-y-4">
      {status}
      <Tabs
        names={["صورت مالی", "سند جدید", "دارایی", "سرمایه‌گذاری", "ورود فایل"]}
        active={tab}
        set={set}
      />
      {["صورت مالی", "سرمایه‌گذاری", "دارایی"].includes(tab) && (
        <Box
          title={
            date(v.span.gte) + " تا " + date(new Date(+new Date(v.span.lt) - 1))
          }
        >
          <Form
            fields={{
              period: [
                "دوره",
                "month",
                {
                  day: "روز",
                  week: "هفته",
                  month: "ماه شمسی",
                  year: "سال",
                  custom: "دلخواه",
                },
              ],
              from: ["تاریخ مبنا (شمسی)", "", "optional"],
              to: ["پایان دلخواه", "", "optional"],
              rate: ["نرخ سالانه در ده‌هزار، اختیاری", "", "optional"],
              rates: ["درصدهای فرضی", "30,40,50,60"],
              futureOwner: [
                "پیش‌بینی مالک مانند ۱۴۱۰/۱/۱ ۵۰۰۰۰ | ۱۴۱۱/۱/۱ -۲۰۰۰",
                "",
                "optional",
              ],
              futureProject: [
                "پیش‌بینی پروژه به همان ترتیب، حداکثر ۱۲ مورد",
                "",
                "optional",
              ],
              terminal: ["ارزش پایانی مالک پس از بدهی", "", "optional"],
              capital: ["سرمایه عملیاتی آغاز دوره", "", "optional"],
              fixed: ["هزینه ثابت دوره", "", "optional"],
              contribution: ["حاشیه هر ساعت دستگاه", "", "optional"],
            }}
            submit={(p) => filter(new URLSearchParams(p as any).toString())}
            label="محاسبه"
          />
        </Box>
      )}
      {tab === "صورت مالی" && (
        <Box title="گزارش مدیریتی • فقط اسناد ثبت‌شده">
          <p>
            علامت مثبت بدهکار و منفی بستانکار است. صدور پاداش هزینه محسوب
            می‌شود. حسابدار باید این رویه را بررسی کند.
          </p>
          {!v.entries.length ? (
            <Empty />
          ) : (
            <Stats
              items={{
                "فروش خالص": money(v.sales),
                ناخالص: money(v.gross),
                "سود پیش از استهلاک، بهره و مالیات": money(v.ebitda),
                استهلاک: money(v.dep),
                "سود عملیاتی": money(v.ebit),
                بهره: money(v.interest),
                مالیات: money(v.tax),
                "سود خالص": money(v.net),
              }}
            />
          )}
          {Object.keys(v.accounts).map((k) => (
            <details key={k}>
              <summary>
                {k
                  .split(":")
                  .map((s) => labels[s] || s)
                  .join(" • ")}{" "}
                • {money(v.accounts[k].movement)}
              </summary>
              <Stats
                items={{
                  ابتدا: money(v.accounts[k].opening),
                  تغییر: money(v.accounts[k].movement),
                  پایان: money(v.accounts[k].closing),
                }}
              />
              {v.entries
                .filter((e: Row) => e.lines.some((l: Row) => l.account === k))
                .map((e: Row) => (
                  <p key={e.id} className="break-all">
                    {date(e.at)} • {e.reason} •{" "}
                    {money(e.lines.find((l: Row) => l.account === k).amount)} •{" "}
                    {e.source}
                  </p>
                ))}
            </details>
          ))}
        </Box>
      )}
      {tab === "صورت مالی" && (
        <Box title="تطبیق ردیف‌های بدون سند متناظر">
          <p>
            بر مبنای تاریخ صدور فاکتور و پرداخت هزینه. این ردیف‌ها به صورت مالی
            اضافه نشده‌اند. برای تأیید، اسناد دستی و فایل ورودی را هم بررسی
            کنید.
          </p>
          <Stats
            items={{
              "فاکتور تسویه‌شده با پرداخت منطبق": money(v.legacy.revenue),
              "هزینه پیشین": money(v.legacy.expenses),
              "ردیف کنارگذاشته‌شده": fa(v.legacy.review),
            }}
          />
          <details>
            <summary>جزئیات ردیف‌ها</summary>
            {v.legacy.bills.map((r: Row) => (
              <p key={r.id}>
                <a href={"/sessions/" + r.session}>
                  {date(r.at)} • {r.code} • {money(r.amount)}{" "}
                  {!r.verified && "• نیاز به بررسی"}
                </a>
              </p>
            ))}
            {v.legacy.costs.map((r: Row) => (
              <p key={r.id}>
                {date(r.paidAt)} • {r.title} • {money(r.amount)}{" "}
                {!r.verified && "• نیاز به بررسی"}
              </p>
            ))}
          </details>
        </Box>
      )}
      {tab === "سند جدید" && (
        <>
          <Box title="ثبت سند • تومان">
            <p>
              عمر پیشنهادی به ماه • کنسول ۴۸، تلویزیون ۶۰، دسته ۱۲، مبلمان ۶۰،
              شبکه و دوربین ۴۸، تهویه ۸۴، دکور ۶۰
            </p>
            <Form
              fields={{
                category: ["دسته", "", categories],
                date: "تاریخ شمسی",
                amount: "مبلغ مثبت",
                account: ["حساب", "", options("بانک|صندوق|پرداختنی")],
                description: "شرح و مرجع",
                title: ["نام دارایی", "", "optional"],
                serial: ["سریال", "", "optional"],
                residual: ["ارزش اسقاط", "", "optional"],
                life: ["عمر به ماه یا واحد", "", "optional"],
                method: [
                  "روش",
                  "monthly",
                  { monthly: "ماهانه", usage: "کارکرد" },
                ],
              }}
              label="ثبت"
              submit={(p) => send("book", p)}
            />
          </Box>
          <Box title="تسویه بدهی فروشنده">
            <Form
              fields={{ amount: "مبلغ", reason: "مرجع پرداخت" }}
              label="ثبت پرداخت"
              submit={(p) => send("vendor", p)}
            />
          </Box>
        </>
      )}
      {tab === "دارایی" && (
        <>
          {!v.assets.length && <Empty />}
          {v.assets.map((x: Row) => (
            <Box key={x.id} title={x.title + " • " + date(x.start)}>
              <Stats
                items={{
                  بها: money(x.cost),
                  دفتری: money(x.book),
                  فروش: x.resale != null ? money(x.resale) : null,
                  "فاصله جایگزینی": x.gap != null ? money(x.gap) : null,
                }}
              />
              <p>
                {x.stale && "ارزیابی نیاز به به‌روزرسانی دارد"} {x.serial}
              </p>
              <details>
                <summary>کد دارایی</summary>
                <QR value={x.id} />
              </details>
              {x.services.map((r: Row) => (
                <div key={r.id}>
                  <p>
                    {date(r.at)} • {info(r).reason}{" "}
                    {+new Date(r.at) <= Date.now() && "• سررسید"}
                  </p>
                  <Form
                    fields={{ date: "تاریخ انجام", reason: "شرح و مرجع سرویس" }}
                    label="ثبت انجام سرویس"
                    submit={(p) =>
                      send("completeService", {
                        ...p,
                        id: x.id,
                        service: r.id,
                        version: r.version,
                      })
                    }
                  />
                </div>
              ))}
              <details>
                <summary>سوابق دارایی • {x.invoice}</summary>
                {x.events.map((r: Row) => (
                  <p key={r.id}>
                    {date(r.at)} •{" "}
                    {r.kind === "repair"
                      ? info(r).reason
                      : r.kind === "depreciation"
                        ? "استهلاک " +
                          money(info(r).value) +
                          " • " +
                          fa(info(r).units) +
                          " واحد"
                        : info(r).source +
                          " • فروش " +
                          money(info(r).resale) +
                          " • جایگزینی " +
                          money(info(r).replacement)}
                  </p>
                ))}
              </details>
              {x.disposed ? (
                "واگذار شده"
              ) : (
                <details>
                  <summary>عملیات</summary>
                  <Form
                    fields={{ date: "موعد سرویس", reason: "شرح سرویس" }}
                    label="یادآوری سرویس"
                    submit={(p) => send("scheduleService", { ...p, id: x.id })}
                  />
                  <Form
                    fields={{ date: "تاریخ شمسی", units: ["واحد مصرف", 1] }}
                    label="ثبت استهلاک ماه"
                    submit={(p) => send("depreciate", { ...p, id: x.id })}
                  />
                  <Form
                    fields={{
                      date: "تاریخ",
                      resale: "فروش احتمالی",
                      replacement: "جایگزینی",
                      source: "منبع",
                    }}
                    label="ثبت استعلام"
                    submit={(p) => send("valuation", { ...p, id: x.id })}
                  />
                  <Form
                    fields={{ date: "تاریخ", reason: "شرح تعمیر" }}
                    label="ثبت سابقه"
                    submit={(p) => send("repair", { ...p, id: x.id })}
                  />
                  <Form
                    fields={{
                      date: "تاریخ",
                      amount: "عایدی",
                      reason: "مرجع واگذاری",
                    }}
                    label="خروج دارایی"
                    submit={(p) => send("dispose", { ...p, id: x.id })}
                  />
                </details>
              )}
            </Box>
          ))}
        </>
      )}
      {tab === "سرمایه‌گذاری" && (
        <>
          <Box title="فرض‌های اسمی • تومان">
            <Stats
              items={{
                "آورده خالص": money(v.capitalIn),
                "جریان آزاد دوره": money(v.fcf),
                "سود اقتصادی": v.economic != null ? money(v.economic) : null,
                "اشغال سربه‌سر": percent(v.breakEven),
                "ارزش پایانی فرضی":
                  v.terminal != null ? money(v.terminal) : null,
              }}
            />
            <p>
              نرخ و ارزش پایانی، فرض سناریو هستند. ارزش پایانی فقط در جریان مالک
              در سناریوی مالک در پایان بازه اضافه می‌شود. در صورت چند تغییر
              علامت یا نبود ریشه قابل تأیید، نرخ بازده داخلی نامشخص است. سود
              اقتصادی با مالیات ثبت‌شده محاسبه می‌شود.
            </p>
          </Box>
          {["owner", "project"].map((k) => {
            const s = v[k],
              scenario = v.scenarios[k];
            return (
              <Box
                key={k}
                title={
                  k === "owner"
                    ? "مالک • آورده منفی، برداشت مثبت"
                    : "پروژه • جریان نقدی بدون تأمین مالی"
                }
              >
                {scenario && (
                  <div>
                    <h3>سناریوی فرضی همراه با جریان‌های واقعی</h3>
                    {v.future[k].map((x: Row, i: number) => (
                      <p key={i}>
                        {date(x.date)} • {money(x.value)}{" "}
                        {k === "owner" &&
                          v.terminal != null &&
                          i === v.future.owner.length - 1 &&
                          " • ارزش پایانی"}
                      </p>
                    ))}
                    <Stats
                      items={{
                        "ارزش فعلی فرضی":
                          scenario.npv != null ? money(scenario.npv) : null,
                        "جمع خالص": money(scenario.net),
                        سرمایه: money(scenario.invested),
                        بازده: percent(scenario.roi),
                        "بازده داخلی": percent(scenario.irr),
                        بازگشت: scenario.payback
                          ? date(scenario.payback)
                          : "بازنگشته",
                      }}
                    />
                  </div>
                )}
                <h3>عملکرد واقعی</h3>
                {!s.flows.length ? (
                  <Empty />
                ) : (
                  <>
                    <Stats
                      items={{
                        سرمایه‌گذاری: money(s.invested),
                        "جمع خالص": money(s.net),
                        "نسبت خالص به سرمایه": percent(s.roi),
                        "بازده داخلی": percent(s.irr),
                        "ارزش فعلی": s.npv != null ? money(s.npv) : null,
                        "نرخ ماهانه": percent(s.monthly),
                        بازگشت: s.payback ? date(s.payback) : "بازنگشته",
                        "بازگشت تنزیلی": s.discounted
                          ? date(s.discounted)
                          : "نامشخص",
                      }}
                    />
                    {v.sensitivities.map((r: Row) => (
                      <p key={r.rate}>
                        فرض {fa(r.rate)}٪ • {money(r[k])}
                      </p>
                    ))}
                    <details>
                      <summary>جریان‌های واقعی تا پایان بازه</summary>
                      {s.flows.map((f: Row, i: number) => (
                        <p key={i}>
                          {date(f.date)} • {money(f.value)}
                        </p>
                      ))}
                    </details>
                  </>
                )}
              </Box>
            );
          })}
        </>
      )}
      {tab === "ورود فایل" && (
        <>
          <Box title="ورود اکسل یا متن جداشده با ویرگول">
            <Form
              fields={{
                file: ["پرونده", "", "file"],
                sheet: ["نام برگه", "", "optional"],
                unit: [
                  "واحد",
                  "",
                  { "": "انتخاب کنید", ریال: "ریال", تومان: "تومان" },
                ],
                sign: ["قرارداد علامت", "", options("مثبت|منفی خروجی")],
                map: ["نگاشت مانند مبلغ=بها،تاریخ=روز", "", "optional"],
              }}
              label="پیش‌نمایش"
              submit={(p) => {
                preview(undefined);
                say("");
                send("preview", p, (r) => preview({ ...r, p }));
              }}
            />
            {msg}
            {batch &&
              (batch.replay ? (
                "قبلاً ثبت شده است"
              ) : (
                <>
                  <Stats
                    items={Object.fromEntries(
                      Object.entries(batch.totals).map(([k, n]) => [
                        k,
                        "پیش از ورود " +
                          money(batch.before[k]) +
                          " • پس از ورود همه ردیف‌های معتبر " +
                          money(batch.before[k] + Number(n)),
                      ]),
                    )}
                  />
                  <div className="max-h-80 overflow-auto">
                    {batch.rows.map((r: Row) => (
                      <p
                        className={r.error || r.duplicate ? "text-warning" : ""}
                        key={r.line}
                      >
                        ردیف {fa(r.line)} • {r.values.date} •{" "}
                        {r.values.category} • {r.values.amount} •{" "}
                        {r.error || (r.duplicate ? "مشابه" : "آماده")}
                      </p>
                    ))}
                  </div>
                  <a
                    download="errors.txt"
                    href={
                      "data:text/plain;charset=utf-8," +
                      encodeURIComponent(
                        batch.rows
                          .filter((r: Row) => r.error || r.duplicate)
                          .map((r: Row) => r.line + " " + (r.error || "مشابه"))
                          .join("\n"),
                      )
                    }
                  >
                    دریافت خطاها
                  </a>
                  <Form
                    fields={{
                      skip: ["ردیف‌های حذف با ویرگول", "", "optional"],
                      accept: ["ردیف مشابه ولی مستقل", "", "optional"],
                      reason: "شرح تطبیق و دلیل حذف",
                      confirm: ["مبالغ بررسی و تأیید شد", false, "check"],
                    }}
                    label="ثبت قطعی دسته"
                    submit={(p) =>
                      send(
                        "commit",
                        { ...batch.p, ...p, id: batch.id, hash: batch.hash },
                        (r) => {
                          preview(undefined);
                          say(
                            r.replay ? "تکراری" : fa(r.count) + " ردیف ثبت شد",
                          );
                        },
                      )
                    }
                  />
                </>
              ))}
          </Box>
          {v.batches.map((d: Row) => (
            <Box key={d.id} title={date(d.at) + " • " + d.id.slice(-8)}>
              {d.state === "active" ? (
                <Form
                  fields={{ reason: "دلیل برگشت" }}
                  label="برگشت کل دسته"
                  submit={(p) => send("undo", { ...p, ...ver(d) })}
                />
              ) : (
                "برگشت داده شده"
              )}
            </Box>
          ))}
        </>
      )}
    </div>
  );
}
