"use client";
import { useState } from "react";
import {
  Box,
  Form,
  Stats,
  Tabs,
  Empty,
  Row,
  states,
  info,
  date,
  money,
  fa,
  ver,
  useApi,
} from "./common";
const percent = (n: number | null) =>
  n == null ? "نامشخص" : fa(n * 100) + "٪";
const weekdays = [
  "شنبه",
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنجشنبه",
  "جمعه",
];
export function Growth({ period = "week" }: { period?: string }) {
  const [tab, set] = useState("عملیات"),
    [query, filter] = useState("period=" + period),
    [combo, stage] = useState<Row>(),
    [campaign, preview] = useState<Row>(),
    [answer, respond] = useState<Row>(),
    [impact, measure] = useState<Row>();
  const { v, send, status } = useApi(false, "section=growth&" + query);
  if (!v) return status;
  const s = v.stats,
    review = v.review,
    devices = Object.fromEntries(v.devices.map((d: Row) => [d.id, d.label]));
  const labels: Row = {
    sent: "ارسال آزمایشی",
    pending: "در صف",
    control: "گروه کنترل",
    suppressed: "متوقف‌شده",
    failed: "خطا",
  };
  return (
    <div className="space-y-4">
      {status}
      <Tabs
        names={["عملیات", "مشتریان", "پیام‌ها", "سالن و انبار"]}
        active={tab}
        set={set}
      />
      {tab === "عملیات" && (
        <>
          <Box title="گزارش عملکرد">
            <Form
              fields={{
                period: [
                  "بازه",
                  period,
                  { day: "روز", week: "هفته", month: "ماه", year: "سال" },
                ],
                from: ["تاریخ مبنا", "", "optional"],
                incremental: [
                  "حاشیه سود افزایشی فرضی باشگاه پیش از هزینه برنامه",
                  "",
                  "optional",
                ],
                overhead: ["سایر هزینه‌های باشگاه به‌جز پاداش", "", "optional"],
              }}
              label="نمایش"
              submit={(p) => filter(new URLSearchParams(p as any).toString())}
            />
            <Stats
              items={{
                "ساعت در دسترس": fa(s.available),
                "ساعت فعال": fa(s.used),
                "دقیقه صورتحساب": fa(s.billed),
                "درآمد هر ساعت ظرفیت":
                  s.perHour != null ? money(s.perHour) : null,
                "درآمد هر ساعت فعال":
                  s.perUsed != null ? money(s.perUsed) : null,
                "میانگین فاکتور": s.average != null ? money(s.average) : null,
                لغو: fa(s.canceled),
                "عدم حضور": fa(s.noShow),
                "همراه بوفه": percent(s.attachment),
                "بازگشت اعضا": percent(v.repeat),
              }}
            />
            <details>
              <summary>تخفیف‌های نیازمند بررسی</summary>
              {s.discounts.map((d: Row) => (
                <a key={d.id} href={"/sessions/" + d.id}>
                  {money(d.amount)}
                </a>
              ))}
            </details>
          </Box>
          <Box title="جذب و بازده باشگاه">
            <Stats
              items={{
                "نخستین خرید شناسایی‌شده": fa(review.acquired),
                "هزینه تبلیغ":
                  review.marketing == null ? null : money(review.marketing),
                "برآورد هزینه جذب":
                  review.cac == null ? null : money(review.cac),
                "تعهد سکه در پایان بازه": money(review.liability),
                "هزینه خالص پاداش": money(review.rewards),
                "هزینه فرضی کل باشگاه":
                  review.cost == null ? null : money(review.cost),
                "بازده فرضی باشگاه": percent(review.roi),
              }}
            />
            <p>
              هزینه جذب از تقسیم هزینه تبلیغ ثبت‌شده بر تعداد خریداران جدید
              شناسایی‌شده به دست می‌آید. برای سناریوی بازده، هر دو فرض را به
              تومان وارد کنید. بازده برابر با مازاد حاشیه افزایشی بر هزینه کل،
              تقسیم بر هزینه کل است.
            </p>
            <details>
              <summary>برگشت‌ها و لغوهای مکرر</summary>
              {review.cancellations.map((r: Row) => (
                <p key={r.customerId}>
                  شناسه {r.customerId} • {fa(r._count)} لغو در دوره
                </p>
              ))}
              {review.refunds.map((r: Row) => (
                <p key={r.id}>
                  {date(r.at)} • {r.source} • {money(r.amount)} • {r.reason}
                </p>
              ))}
            </details>
          </Box>
          <Box title="برآورد اشغال بر اساس روز و ساعت مشابه">
            <p>درصد استفاده و تعداد نمونه دستگاه‌ساعت</p>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
              {Object.keys(s.heat).map((k) => {
                const [w, h] = k.split("-").map(Number),
                  x = s.heat[k],
                  rate = x.available ? x.used / x.available : null;
                return (
                  <div
                    className="rounded-lg p-2 text-xs"
                    key={k}
                    style={{
                      backgroundColor:
                        "rgba(13,148,136," + (0.08 + 0.45 * (rate || 0)) + ")",
                    }}
                  >
                    {weekdays[w]} {fa(h)}
                    <br />
                    {percent(rate)} • {fa(x.count)}
                  </div>
                );
              })}
            </div>
          </Box>
          <Box title={"پیش‌بینی اشغال فردا • " + date(v.outlook.date)}>
            <p>
              میانگین روزهای هم‌نام در هشت هفته گذشته به نسبت ظرفیت در دسترس، از
              نخستین روز کامل ثبت بازی
            </p>
            {v.outlook.suggestion && (
              <details>
                <summary>
                  پیشنهاد محدود ساعت {fa(v.outlook.suggestion.from)} تا{" "}
                  {fa(v.outlook.suggestion.to)} فردا
                </summary>
                <p>
                  کمترین اشغال تاریخی زیر ۲۵ درصد با دست‌کم چهار نمونه
                  دستگاه‌ساعت. تخفیف برای شروع بازی در این ساعت است. این پیشنهاد
                  جای دستگاه را رزرو نمی‌کند.
                </p>
                <Form
                  fields={{
                    title: "عنوان",
                    rate: "تخفیف از ده‌هزار",
                    stock: "حداکثر دفعات استفاده",
                  }}
                  label="تأیید و ثبت پیشنهاد فردا"
                  submit={(p) =>
                    send("offer", { ...p, ...v.outlook.suggestion })
                  }
                />
              </details>
            )}
            {!v.outlook.bands.length && <p>داده کافی نیست</p>}
            {v.outlook.bands.map((b: Row) => (
              <p key={b.hour}>
                ساعت {fa(b.hour)} • {percent(b.occupancy)} • {fa(b.samples)}{" "}
                نمونه دستگاه‌ساعت
              </p>
            ))}
          </Box>
          <Box title="دستیار محلی • فقط خواندنی">
            <Form
              fields={{
                question: [
                  "پرسش",
                  "جمع‌بندی",
                  {
                    جمع‌بندی: "خلاصه عملکرد دوره",
                    فروش: "فروش خالص چقدر است؟",
                    ظرفیت: "ظرفیت استفاده‌شده چقدر است؟",
                    رزرو: "چند لغو و عدم حضور داریم؟",
                  },
                ],
                period: ["بازه", "day", { day: "امروز", week: "هفته جاری" }],
              }}
              label="پاسخ"
              submit={(p) => send("ask", p, respond)}
            />
            {answer && (
              <a href={answer.link} className="text-brand">
                {answer.text} • منبع
              </a>
            )}
          </Box>
        </>
      )}
      {tab === "مشتریان" && (
        <Box title="سابقه خرید و بازگشت اعضا">
          <details>
            <summary>ماندگاری در ماه پس از اولین خرید</summary>
            {!v.cohorts.length && <Empty />}
            {v.cohorts.map((r: Row) => (
              <p key={r.month}>
                {r.month} • {fa(r.returned)} از {fa(r.members)} •{" "}
                {percent(r.returned / r.members)}
              </p>
            ))}
          </details>
          {!v.customers.length && <Empty />}
          {v.customers.map((c: Row) => (
            <details key={c.id}>
              <summary>
                {c.alias} • {c.segment} • {fa(c.frequency)} مراجعه •{" "}
                {money(c.spend)}
              </summary>
              <p>
                شناسه {c.id} • تازگی، تعداد و ارزش {c.rfm.map(fa).join("، ")} •{" "}
                {c.tags.join("، ")} • دیدار گروهی {fa(c.groupVisits)} • ساعت
                پرتکرار {c.preferred == null ? "نامشخص" : fa(c.preferred)}
              </p>
              {c.consents.map((r: Row, i: number) => (
                <p key={i}>
                  {date(r.date)} •{" "}
                  {r.marketing ? "رضایت تبلیغاتی" : "لغو تبلیغات"}
                </p>
              ))}
              <p>
                {c.recency == null
                  ? "بدون مراجعه"
                  : fa(c.recency) + " روز از آخرین مراجعه"}{" "}
                • آغاز {c.cohort} •{" "}
                {c.marketing ? "با رضایت تبلیغات" : "بدون تبلیغات"}
              </p>
              <p>
                {c.games.join("، ")} • {c.months.join("، ")}
              </p>
              {c.history.map((h: Row) => (
                <a
                  className="block text-brand"
                  key={h.invoice}
                  href={"/invoices/" + h.invoice}
                >
                  {date(h.at)} • {money(h.net)}
                </a>
              ))}
            </details>
          ))}
        </Box>
      )}
      {tab === "پیام‌ها" && (
        <>
          <Box title="پیام تبلیغاتی • شبیه‌ساز داخلی">
            <Form
              fields={{
                title: "متن پیام",
                trigger: [
                  "مخاطب",
                  "همه",
                  {
                    ...Object.fromEntries(
                      [
                        "دانشجو",
                        "کاپیتان",
                        "تولد",
                        "اشتراک",
                        "انقضا",
                        "رزرو رهاشده",
                        "سطح",
                        "بازی تازه",
                        "مسابقه",
                        "بازخورد",
                      ].map((k) => [k, k]),
                    ),
                    "14": "بازگشت ۱۴ روز",
                    "30": "بازگشت ۳۰ روز",
                    "60": "بازگشت ۶۰ روز",
                    همه: "همه",
                    تازه: "خوشامد",
                    "دومین دیدار": "دیدار دوم",
                    وفادار: "وفادار",
                    غیرفعال: "غیرفعال",
                  },
                ],
                window: ["بازه بررسی تبدیل به روز", 7],
                delay: ["تأخیر روز", 3],
                cost: "هزینه هر پیام (تومان)",
                limit: "سقف مخاطب",
              }}
              label="پیش‌نمایش"
              submit={(p) => send("campaign", p, (r) => preview({ ...r, p }))}
            />
            {campaign && (
              <>
                <p>
                  {fa(campaign.count)} مخاطب، {fa(campaign.holdout)} کنترل،{" "}
                  {money(campaign.price)} • {campaign.p.title}
                </p>
                <button
                  className="btn-primary"
                  onClick={() =>
                    send(
                      "campaign",
                      { ...campaign.p, hash: campaign.hash },
                      () => preview(undefined),
                    )
                  }
                >
                  صف‌بندی آزمایشی
                </button>
              </>
            )}
            <button
              className="btn-secondary"
              onClick={() => send("maintenance")}
            >
              بازبینی و پردازش صف
            </button>
            <Stats
              items={Object.fromEntries(
                v.jobs.map((j: Row) => [labels[j.state], fa(j._count)]),
              )}
            />
            <p>
              برای برآورد، دست‌کم سی نفر با بازه کامل در هر گروه لازم است. نتیجه
              پس از هزینه پیام و پاداش محاسبه می‌شود.
            </p>
            {impact && (
              <Stats
                items={{
                  دریافت‌کننده: fa(impact.sent.size),
                  "تبدیل دریافت‌کنندگان": fa(impact.sent.converted),
                  کنترل: fa(impact.control.size),
                  "تبدیل کنترل": fa(impact.control.converted),
                  "فروش افزایشی برآوردی":
                    impact.increment != null
                      ? money(impact.increment)
                      : "نمونه ناکافی",
                }}
              />
            )}
            {v.docs
              .filter((r: Row) => r.kind === "campaign")
              .map((r: Row) => (
                <p key={r.id}>
                  {info(r).title}{" "}
                  <button
                    className="btn-ghost"
                    onClick={() => send("evaluate", { id: r.id }, measure)}
                  >
                    اثر
                  </button>
                  <button
                    className="btn-secondary"
                    onClick={() => send("pause", ver(r))}
                  >
                    {r.state === "active" ? "توقف" : "فعال کردن"}
                  </button>
                </p>
              ))}
          </Box>
        </>
      )}
      {tab === "سالن و انبار" && (
        <>
          <Box title="کسر ظرفیت">
            <Form
              fields={{
                kind: [
                  "علت",
                  "outage",
                  { outage: "خرابی", holiday: "تعطیلی کل سالن" },
                ],
                device: ["دستگاه", "", devices],
                title: "شرح",
                date: "تاریخ شمسی",
                from: ["از ساعت", 12],
                to: ["تا ساعت", 24],
              }}
              label="ثبت"
              submit={(p) => send(p.kind, p)}
            />
          </Box>
          <Box title="بسته بوفه">
            <Form
              fields={{
                title: "نام بسته",
                first: [
                  "قلم اول",
                  "",
                  Object.fromEntries(v.menu.map((m: Row) => [m.id, m.name])),
                ],
                second: [
                  "قلم دوم",
                  "",
                  Object.fromEntries(v.menu.map((m: Row) => [m.id, m.name])),
                ],
                price: "قیمت بسته به تومان",
              }}
              label="پیش‌نمایش بسته"
              submit={(p) => send("combo", p, (r) => stage({ ...r, p }))}
            />
            {combo && (
              <p>
                {combo.title} • {combo.names.join(" و ")} • عادی{" "}
                {money(combo.menuPrice)} • بسته {money(combo.price)}{" "}
                <button
                  className="btn-primary"
                  onClick={() =>
                    send("combo", { ...combo.p, hash: combo.hash }, () =>
                      stage(undefined),
                    )
                  }
                >
                  فعال‌سازی
                </button>
              </p>
            )}
            {v.docs
              .filter((r: Row) => r.kind === "combo")
              .map((r: Row) => (
                <p key={r.id}>
                  {info(r).title} • {money(info(r).price)}{" "}
                  <button
                    className="btn-secondary"
                    onClick={() => send("pause", ver(r))}
                  >
                    {r.state === "active" ? "توقف" : "فعال کردن"}
                  </button>
                </p>
              ))}
          </Box>
          <Box title="ورود کالا یا ضایعات">
            <Form
              fields={{
                id: [
                  "قلم",
                  "",
                  Object.fromEntries(v.menu.map((m: Row) => [m.id, m.name])),
                ],
                qty: "تعداد",
                cost: "بهای واحد به تومان",
                title: "شرح و مرجع",
                waste: ["ضایعات", false, "check"],
              }}
              label="ثبت گردش"
              submit={(p) => send("stock", p)}
            />
          </Box>
          <Box title="تحویل شیفت، نوبت انتظار و رویدادها">
            {v.docs.map((d: Row) => (
              <p key={d.id}>
                {date(d.at)} • {info(d).title || info(d).note}{" "}
                {d.kind === "shift" && "مغایرت " + money(info(d).difference)}
              </p>
            ))}
          </Box>
        </>
      )}
    </div>
  );
}
