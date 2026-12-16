"use client";
import { useState } from "react";
import { Offers } from "./Offers";
import { Growth } from "./Growth";
import { Archive } from "./Archive";
import { Finance } from "./Finance";
import { Pay } from "./Pay";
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
import { QR } from "./Club";
export function Center({ period }: { period?: string }) {
  const [tab, set] = useState(period ? "رشد" : "باشگاه"),
    [preview, show] = useState<Row>(),
    [template, pick] = useState(0);
  const { v, send, status } = useApi();
  if (!v) return status;
  const docs = (kind: string) => v.docs.filter((r: Row) => r.kind === kind);
  const t = v.templates[template],
    b = v.budget;
  const settings: Row = {
    side: "بوفه، رویداد و اشتراک (نرخ)، بازگشت دوم، دستی، عضویت، نظر، صندوق و وظایف (تومان)",
    tiers: "مرز امتیازها",
    rates: "نرخ سطوح",
    birthday: "هدیه تولد در هر سطح (تومان سکه)",
    advanceDays: "روز رزرو زودتر برای هر سطح",
    priority: "اولویت انتظار هر سطح (عدد بزرگ‌تر زودتر)",
    guests: "سهمیه مهمان هر سطح در ماه",
    entries: "سهمیه ورود مسابقه هر سطح در ماه",
    cap: "حد خرج سکه",
    expiry: "عمر سکه به روز",
    window: "دوره امتیاز به روز",
    budget: "بودجه ماهانه",
    float: "تنخواه هدف",
    alert: "هشدار تنخواه",
    threshold: "حد پیش‌تأیید",
    sideCap: "سقف جانبی",
    base: "حقوق پایه",
    limit: "سقف پیام هفتگی",
    inactive: "روزهای عدم فعالیت",
    open: "ساعت باز شدن",
    close: "ساعت بستن",
    brackets: "نرخ‌های پلکانی",
  };
  const stage = (action: string, p: Row) =>
    send(action, p, (r) => show({ action, p, ...r }));
  return (
    <main className="space-y-4 text-sm">
      <h1 className="text-xl font-bold">مرکز مدیریت چک‌پوینت</h1>
      <Tabs
        names={[
          "باشگاه",
          "قواعد",
          "تسویه‌ها",
          "کارکنان",
          "مالی",
          "سوابق پیشین",
          "رشد",
          "اشتراک و لیگ",
          "تنظیمات",
        ]}
        active={tab}
        set={(x) => {
          set(x);
          show(undefined);
        }}
      />
      {status}
      {tab === "اشتراک و لیگ" && <Offers manager v={v} send={send} />}
      {tab === "رشد" && <Growth period={period} />}
      {tab === "مالی" && <Finance />}
      {tab === "سوابق پیشین" && <Archive />}
      {tab === "کارکنان" && <Pay manager />}
      {tab === "باشگاه" && (
        <>
          {v.reminders.map((r: Row) => (
            <Box key={r.id} title={"موعد سرویس • " + info(r).title}>
              <p>
                {date(r.at)} • {info(r).reason}
              </p>
              <button onClick={() => set("مالی")}>پیگیری در بخش دارایی</button>
            </Box>
          ))}
          {docs("referral")
            .filter((d: Row) => d.state === "flagged")
            .map((d: Row) => (
              <Box key={d.id} title={"دعوت پرتکرار • " + info(d).inviter}>
                <Form
                  fields={{
                    reason: "دلیل بررسی",
                    accept: ["معتبر است", false, "check"],
                  }}
                  label="ثبت نتیجه"
                  submit={(p) => send("referralReview", { ...p, ...ver(d) })}
                />
              </Box>
            ))}
          <Box title="بودجه صدور ماه جاری">
            <Stats
              items={{
                "فروش بازی": money(b.sales),
                سقف: money(b.limit),
                "صدور خالص": money(b.issued),
                "رزرو مأموریت‌ها": money(b.reserved),
                "باقی‌مانده بودجه": money(b.headroom),
                "مانده فعال": money(b.outstanding),
                مصرف: money(b.redeemed),
              }}
            />
          </Box>
          <Box title="نیاز به بررسی">
            {!docs("unfunded").length && !docs("shortfall").length && <Empty />}
            {v.docs
              .filter(
                (d: Row) =>
                  ["shortfall", "unfunded", "feedback"].includes(d.kind) &&
                  d.state === "active",
              )
              .map((d: Row) => (
                <p key={d.id}>
                  {d.kind === "shortfall"
                    ? "کسری پاداش"
                    : d.kind === "feedback"
                      ? "نظر مشتری"
                      : "انتظار بودجه"}{" "}
                  •{" "}
                  {info(d).text ||
                    (info(d).minutes
                      ? fa(info(d).minutes) + " دقیقه"
                      : money(info(d).amount || info(d).value))}{" "}
                  • {date(d.at)}
                </p>
              ))}
          </Box>
          <Box title="درخواست‌های سالن و تحویل جایزه">
            {!v.orders.length && <Empty />}
            {v.orders.map((d: Row) => (
              <p key={d.id}>
                {info(d).station} {info(d).title}{" "}
                <button
                  className="btn-secondary"
                  onClick={() =>
                    send(d.kind === "order" ? "order" : "finish", ver(d))
                  }
                >
                  انجام شد
                </button>
              </p>
            ))}
          </Box>
          <Box title="جایزه جدید">
            <Form
              fields={{
                title: "عنوان",
                type: [
                  "نوع",
                  "زمان",
                  Object.fromEntries(
                    ["زمان", "خوراکی", "ظاهر", "مهمان", "مسابقه"].map((s) => [
                      s,
                      s,
                    ]),
                  ),
                ],
                price: "ارزش سکه به تومان",
                stock: "موجودی",
              }}
              submit={(p) => send("shop", p)}
              label="افزودن به فروشگاه"
            />
          </Box>
          <Box title="کد دستگاه‌ها">
            {v.devices.map((d: Row) => (
              <details key={d.id}>
                <summary>{d.label}</summary>
                <QR value={location.origin + "/account/club?device=" + d.id} />
              </details>
            ))}
          </Box>
        </>
      )}
      {tab === "تسویه‌ها" && (
        <Box title="برگشت وجه بازی پس از بازپرداخت دستی">
          {!docs("sale").length && <Empty />}
          {docs("sale").map((d: Row) => (
            <details key={d.id}>
              <summary>
                {date(d.at)} • {money(info(d).net - info(d).refunded)} •{" "}
                {states[d.state]}
              </summary>
              <a className="text-brand" href={"/invoices/" + d.id.slice(5)}>
                مشاهده فاکتور
              </a>
              <Form
                fields={{
                  amount: "مبلغ برگشت (تومان)",
                  reason: "علت و مرجع",
                  source: ["منبع", "bank", { bank: "بانک", cash: "صندوق" }],
                }}
                label="ثبت برگشت"
                submit={(p) =>
                  send("refund", {
                    ...p,
                    invoiceId: d.id.slice(5),
                    version: d.version,
                  })
                }
              />
            </details>
          ))}
        </Box>
      )}
      {tab === "تنظیمات" && (
        <Box title="نسخه جدید سیاست‌ها">
          <p>
            نرخ‌ها بر حسب یک ده‌هزارم، اعداد فهرست با ویرگول و مبلغ‌ها به تومان
            هستند. ترتیب سطح‌ها از تازه‌کار تا افسانه‌ای است. عدد صفر مزیت را
            غیرفعال می‌کند.
          </p>
          <Form
            fields={{
              ...Object.fromEntries(
                Object.keys(settings).map((k) => [
                  k,
                  [settings[k], String(v.policy[k])],
                ]),
              ),
              start: "تاریخ شروع شمسی",
            }}
            label="پیش‌نمایش"
            submit={(p) => stage("policy", p)}
          />
        </Box>
      )}
      {tab === "قواعد" && (
        <>
          <Box title="الگوی پیشنهادی">
            <select
              className="input"
              value={template}
              onChange={(e) => pick(+e.target.value)}
            >
              {v.templates.map((r: string[], i: number) => (
                <option key={i} value={i}>
                  {r[0]}
                </option>
              ))}
            </select>
            <Form
              key={template}
              fields={{
                title: ["عنوان", t[0]],
                threshold: ["آستانه", t[2]],
                audience: [
                  "مخاطب",
                  "همه",
                  Object.fromEntries(
                    ["همه", "دانشجو", "گروهی", "تازه", "بازگشتی"].map((x) => [
                      x,
                      x,
                    ]),
                  ),
                ],
                amount: ["مقدار پاداش (سکه به تومان)", t[4]],
                from: ["از ساعت", t[1] === "noon" ? 12 : 0],
                to: ["تا ساعت", t[1] === "noon" ? 15 : 24],
                days: ["روزها از شنبه صفر تا جمعه شش", "0123456"],
                window: ["مهلت به روز", 7],
                cooldown: ["فاصله به روز", 0],
                budget: "بودجه تومان",
                stock: "ظرفیت",
                start: "شروع شمسی",
                end: "پایان شمسی",
                ...(t[3] === "coins"
                  ? {
                      guaranteed: [
                        "تضمین کل ظرفیت از بودجه همین ماه",
                        false,
                        "check",
                      ] as [string, boolean, "check"],
                    }
                  : {}),
                stack: ["ترکیب با پیشنهاد دیگر", false, "check"],
              }}
              label="پیش‌نمایش"
              submit={(p) => stage("rule", { ...p, event: t[1], kind: t[3] })}
            />
          </Box>
          <Box title="قوانین و کالاها">
            {[...docs("rule"), ...docs("shop")].map((d) => (
              <p key={d.id}>
                {info(d).title} • {fa(info(d).stock)}{" "}
                <button
                  className="btn-secondary"
                  onClick={() => send("pause", ver(d))}
                >
                  {d.state === "active" ? "توقف" : "فعال کردن"}
                </button>
              </p>
            ))}
          </Box>
        </>
      )}
      {preview && (
        <Box title="پیش‌نمایش">
          <Stats
            items={Object.fromEntries(
              Object.entries(preview.p)
                .filter(
                  ([k]) =>
                    settings[k] ||
                    ["title", "amount", "start", "stock"].includes(k),
                )
                .map(([k, val]) => [
                  settings[k] ||
                    (
                      {
                        title: "عنوان",
                        amount: "مقدار",
                        start: "شروع",
                        stock: "ظرفیت",
                      } as Row
                    )[k],
                  String(val),
                ]),
            )}
          />
          {preview.simulation && (
            <Stats
              items={{
                "حداکثر دفعات با بودجه قانون": fa(preview.simulation.capacity),
                "قابل تأمین از بودجه فعلی": fa(preview.simulation.fundable),
                "رزرو پیشنهادی": money(preview.simulation.hold),
                "آزاد پس از رزرو": money(preview.simulation.after),
              }}
            />
          )}
          <p>
            {preview.warning} • بودجه آزاد {money(preview.budget.headroom)}
          </p>
          <button
            className="btn-primary"
            onClick={() =>
              send(preview.action, { ...preview.p, hash: preview.hash }, () =>
                show(undefined),
              )
            }
          >
            تأیید همین نسخه
          </button>
        </Box>
      )}
    </main>
  );
}
