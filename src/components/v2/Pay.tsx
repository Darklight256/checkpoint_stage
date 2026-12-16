"use client";
import { useState } from "react";
import {
  Box,
  Form,
  Stats,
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
const monthLabel = (key: string) =>
  key.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]).replace("-", "/");
export function Pay({ manager = false }: { manager?: boolean }) {
  const [draft, show] = useState<Row>();
  const [owner, pick] = useState(""),
    [filter, set] = useState(""),
    [when, asOf] = useState("");
  const { v, send, status } = useApi(
    false,
    new URLSearchParams({ section: "pay", owner, date: when }).toString(),
  );
  if (!v) return status;
  const w = v.slip;
  const categories: Row = {
    utility: "قبوض",
    inventory: "موجودی",
    asset: "دارایی",
    repairs: "تعمیر",
    other: "سایر",
  };
  const permits = Object.fromEntries(
    v.requests
      .filter((r: Row) => r.kind === "permission" && r.state === "approved")
      .map((r: Row) => [
        r.id,
        JSON.parse(r.details).note + " • " + money(r.amount),
      ]),
  );
  const total = (s: string) =>
    v.requests
      .filter((r: Row) => r.state === s && r.kind !== "permission")
      .reduce((n: number, r: Row) => n + r.amount, 0);
  const rows = v.requests.filter((r: Row) => !filter || r.state === filter);
  const names = Object.fromEntries(
    v.workers.map((u: Row) => [u.id, u.fullName]),
  );
  return (
    <main className="space-y-4 text-sm">
      {status}
      {!manager && v.orders.length > 0 && (
        <Box title="درخواست‌های سالن">
          {v.orders.map((d: Row) => (
            <details key={d.id}>
              <summary>
                {info(d).station} {info(d).title}
              </summary>
              <button
                className="btn-primary"
                onClick={() =>
                  send(d.kind === "order" ? "order" : "finish", ver(d))
                }
              >
                تأیید و انجام
              </button>
              {d.kind === "service" && (
                <Form
                  fields={{ reason: "دلیل رد" }}
                  label="رد درخواست"
                  submit={(p) =>
                    send("finish", { ...ver(d), ...p, reject: true })
                  }
                />
              )}
            </details>
          ))}
        </Box>
      )}
      {manager && (
        <Box title="کارمند">
          <select
            className="input"
            aria-label="کارمند"
            value={w?.owner || ""}
            onChange={(e) => pick(e.target.value)}
          >
            {v.workers.map((u: Row) => (
              <option value={u.id} key={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>
          {!w && <Empty />}
        </Box>
      )}
      {!manager && (
        <Box title="تحویل شیفت">
          <Form
            fields={{
              kind: ["مرحله", "open", { open: "شروع", close: "پایان" }],
              cash: "وجه نقد شمارش‌شده",
              note: "شرح تحویل",
              checked: ["کنترل دستگاه‌ها و صندوق", false, "check"],
            }}
            label="ثبت شیفت"
            submit={(p) => send("shift", p)}
          />
        </Box>
      )}
      {w && (
        <>
          <Box
            title={
              "فیش " + monthLabel(w.key) + " • " + (w.closed ? "بسته" : "موقت")
            }
          >
            <Form
              fields={{ date: ["تاریخ شمسی فیش", when, "optional"] }}
              label="نمایش دوره"
              submit={(p) => asOf(p.date)}
            />
            <Stats
              items={{
                "جانبی پیشنهادی": money(w.side.amount),
                "پایه ماه": w.contract && money(w.contract),
                "تا امروز (برآورد)": money(w.earned),
                "حقوق ثبت‌شده": money(w.posted),
                "فروش بازی": money(w.sales),
                مبنا: w.base && money(w.base),
                "پورسانت احتمالی": w.estimate && money(w.estimate.amount),
                "هدف روزانه": w.target !== null ? money(w.target) : null,
                "پاداش مصوب": money(w.bonus),
                "بازپرداخت هزینه": money(w.reimburse),
                پرداختی: money(w.paid),
                مسدود: money(w.held),
                "قابل برداشت": money(w.available),
                "تنخواه آزاد": money(w.petty),
                "تنخواه در بررسی": money(w.reserved),
              }}
            />
            {w.countDue && (
              <p className="text-warning">زمان شمارش هفتگی تنخواه رسیده است.</p>
            )}
            {w.lastCount && (
              <p>
                آخرین شمارش {date(w.lastCount.at)} • مغایرت{" "}
                {money(info(w.lastCount).difference)} • {info(w.lastCount).note}
              </p>
            )}
            {!manager && (
              <details>
                <summary>شمارش تنخواه</summary>
                <Form
                  fields={{
                    actual: "مبلغ واقعی باقی‌مانده (تومان)",
                    note: ["علت مغایرت", "", "optional"],
                  }}
                  label="ثبت شمارش"
                  submit={(p) => send("pettyCount", p)}
                />
              </details>
            )}
            {w.estimate && (
              <p>
                {w.estimate.next
                  ? "تا پله بعد " + money(w.base + w.estimate.next - w.sales)
                  : "بالاترین پله فروش"}{" "}
                • مبنا {money(w.base)}
              </p>
            )}
            {w.low && <p className="text-warning">تنخواه زیر حد هشدار است.</p>}
            <details>
              <summary>جزئیات محاسبه و گردش</summary>
              <p>
                {fa(w.jd)} روز از {fa(w.days)} روز •{" "}
                {w.estimate?.parts.map(money).join(" + ")}
              </p>
              {w.entries.map((l: Row) => (
                <p key={l.id}>
                  {date(l.entry.at)} • {l.entry.reason} •{" "}
                  {money(Math.abs(l.amount))}
                </p>
              ))}
              <p>
                پاداش‌های جانبی به ترتیب بوفه، رویداد، اشتراک، دیدار دوم، بازگشت
                دستی، عضویت، نظر، صندوق و وظایف
              </p>
              {w.side.rows.map(money).join(" + ")}
              {w.adjustments.map((r: Row) => (
                <p key={r.id}>
                  {info(r).reason} • {money(info(r).amount)}
                </p>
              ))}
            </details>
          </Box>
          {manager ? (
            <>
              <Box title="قرارداد و مقصد تأییدشده">
                <Form
                  fields={{
                    base: ["پایه ماهانه به تومان", v.policy?.base || 30000000],
                    start: "شروع شمسی",
                    end: ["پایان غیرشامل", "", "optional"],
                    card: "شماره کارت یا شبا بدون حروف",
                    verified: ["مقصد را بررسی کردم", false, "check"],
                  }}
                  label="ثبت نسخه"
                  submit={(p) => send("contract", { ...p, owner: w.owner })}
                />
              </Box>
              <Box title="حقوق و پورسانت">
                <Form
                  fields={{ date: "تاریخ دوره بعد" }}
                  label="برآورد از سه ماه کامل"
                  submit={(p) => send("draft", { ...p, owner: w.owner }, show)}
                />
                {draft && (
                  <div>
                    {draft.months.map((m: Row) => (
                      <p key={m.key}>
                        {monthLabel(m.key)} • {fa(m.samples)} نمونه • حذف{" "}
                        {fa(m.excluded)} • {fa(m.hours)} ساعت •{" "}
                        {m.normalized ? money(m.normalized) : "ناقص"}
                      </p>
                    ))}
                    <p>
                      {draft.amount
                        ? money(draft.amount)
                        : "مبنا باید دستی تعیین شود"}
                    </p>
                  </div>
                )}
                <details>
                  <summary>برنامه کار و تعدیل حضور</summary>
                  <Form
                    fields={{
                      date: "روز شمسی",
                      from: "از ساعت",
                      to: "تا ساعت",
                    }}
                    label="برنامه شیفت"
                    submit={(p) => send("rota", { ...p, owner: w.owner })}
                  />
                  <Form
                    fields={{
                      date: "روز شمسی",
                      amount: "مبلغ تعدیل با علامت",
                      reason: "علت",
                    }}
                    label="تعدیل کارکرد"
                    submit={(p) => send("attendance", { ...p, owner: w.owner })}
                  />
                  <Form
                    fields={{
                      date: "روز شمسی",
                      member: "شناسه عضو",
                      reason: "مستندات تماس",
                    }}
                    label="بازگشت دستی"
                    submit={(p) => send("winback", { ...p, owner: w.owner })}
                  />
                  <Form
                    fields={{
                      member: "شناسه عضو",
                      reason: "مستندات فروش توسط این کارمند",
                    }}
                    label="انتساب اولین اشتراک پرداخت‌شده"
                    submit={(p) =>
                      send("attributeSubscription", { ...p, owner: w.owner })
                    }
                  />
                  <Form
                    fields={{
                      date: "روز شمسی",
                      reference: "کد رویداد",
                      revenue: "درآمد",
                      cost: "هزینه",
                      reason: "مرجع اسناد",
                    }}
                    label="ثبت مبنای پاداش رویداد"
                    submit={(p) =>
                      send("eventProfit", { ...p, owner: w.owner })
                    }
                  />
                </details>
                <Form
                  fields={{ date: "تاریخ شمسی تا روز محاسبه" }}
                  label="ثبت مابه‌التفاوت حقوق"
                  submit={(p) => send("salary", { ...p, owner: w.owner })}
                />
                <Form
                  fields={{
                    date: "ماه آینده (تاریخ شمسی)",
                    amount: "مبنای فروش به تومان",
                    reason: "منبع و علت",
                  }}
                  label="تثبیت مبنا"
                  submit={(p) => send("baseline", { ...p, owner: w.owner })}
                />
                <Form
                  fields={{
                    date: "تاریخ ماه پایان‌یافته",
                    side: ["جانبی جایگزین (خالی یعنی خودکار)", "", "optional"],
                    reason: "مستندات",
                  }}
                  label="ارسال محاسبه برای تأیید"
                  submit={(p) => send("bonus", { ...p, owner: w.owner })}
                />
                <Form
                  fields={{
                    amount: "مبلغ اصلاح با علامت",
                    reason: "علت و مرجع",
                  }}
                  label="ثبت اصلاح"
                  submit={(p) => send("adjust", { ...p, owner: w.owner })}
                />
              </Box>
            </>
          ) : (
            <>
              <Box
                title={
                  "درخواست برداشت • " + (w.destination || "نیاز به تأیید مقصد")
                }
              >
                <Form
                  fields={{
                    amount: "مبلغ به تومان",
                    note: ["یادداشت", "", "optional"],
                  }}
                  label="برداشت"
                  submit={(p) => send("withdraw", p)}
                />
                <button className="btn-secondary" onClick={() => send("fund")}>
                  درخواست شارژ تنخواه
                </button>
              </Box>
              <details>
                <summary>مساعده با تأیید جداگانه</summary>
                <Form
                  fields={{ amount: "مبلغ به تومان", recovery: "روش بازگشت" }}
                  label="درخواست مساعده"
                  submit={(p) => send("advance", p)}
                />
              </details>
              <Box title="پیش از خرید">
                <Form
                  fields={{
                    amount: "سقف به تومان",
                    category: ["دسته", "other", categories],
                    note: "شرح خرید",
                  }}
                  label="درخواست مجوز"
                  submit={(p) => send("permission", p)}
                />
              </Box>
              <Box title="خرید انجام‌شده">
                <Form
                  fields={{
                    amount: "مبلغ کل (تومان)",
                    category: ["دسته", "other", categories],
                    permission: [
                      "مجوز قبلی",
                      "none",
                      { none: "بدون مجوز", ...permits },
                    ],
                    petty: ["از تنخواه (بقیه شخصی)", 0],
                    image: ["تصویر رسید", "", "file"],
                    note: ["شرح", "", "optional"],
                  }}
                  label="ثبت هزینه"
                  submit={(p) =>
                    send("expense", {
                      ...p,
                      permission:
                        p.permission === "none" ? undefined : p.permission,
                    })
                  }
                />
              </Box>
            </>
          )}
        </>
      )}
      {manager && (
        <Box title="کل بدهی به کارکنان با احتساب مبالغ مسدود">
          <Stats
            items={Object.fromEntries(
              v.liabilities.map((l: Row) => [names[l.owner], money(l.amount)]),
            )}
          />
        </Box>
      )}
      <Box title="درخواست‌ها">
        <Stats
          items={{
            "در انتظار": money(total("pending")),
            "آماده پرداخت": money(total("approved")),
            "انجام شده": money(total("paid")),
          }}
        />
        <select
          className="input"
          aria-label="وضعیت"
          onChange={(e) => set(e.target.value)}
        >
          <option value="">همه</option>
          {[
            "pending",
            "approved",
            "paid",
            "returned",
            "rejected",
            "canceled",
          ].map((k) => (
            <option key={k} value={k}>
              {states[k]}
            </option>
          ))}
        </select>
        {!rows.length && <Empty />}
        {rows.map((r: Row) => {
          const d = JSON.parse(r.details),
            pending = r.state === "pending",
            approved = r.state === "approved";
          return (
            <details
              key={r.id}
              className="border-t border-border py-3 space-y-3"
            >
              <summary className="cursor-pointer">
                {names[r.owner]} • {states[r.kind]} • {money(r.amount)} •{" "}
                {states[r.state]}
              </summary>
              <p>
                {date(r.at)} {categories[d.category]}{" "}
                {d.permission && " • با مجوز خرید"}{" "}
                {d.mismatch && " • مجوز نامعتبر"} • {r.destination} {d.note}{" "}
                {d.reason} {r.proof} {d.bank}
              </p>
              {r.kind === "expense" && (
                <p>
                  تنخواه {money(r.petty)} • شخصی {money(r.amount - r.petty)}{" "}
                  {!!d.gap && (
                    <span className="text-warning">
                      {" "}
                      • در انتظار تأمین تنخواه {money(d.gap)}{" "}
                    </span>
                  )}
                  {d.exception && "• استثنا، ثبت علت الزامی است"}
                </p>
              )}
              {r.kind === "commission" && r.state === "paid" && (
                <>
                  <p>پاداش پس از اصلاح {money(d.corrected ?? r.amount)}</p>
                  {manager && (
                    <Form
                      fields={{
                        total: "مبلغ نهایی پاداش (تومان)",
                        reason: "علت تغییر",
                      }}
                      label="ثبت اختلاف با سند قبلی"
                      submit={(p) => send("correctBonus", { ...p, ...ver(r) })}
                    />
                  )}
                </>
              )}
              {[d.image, d.proof].filter(Boolean).map((id) => (
                <a
                  key={id}
                  href={"/api/v2?receipt=" + id}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary"
                >
                  مشاهده رسید
                </a>
              ))}
              {v.decisions
                .filter((l: Row) => info(l).request === r.id)
                .map((l: Row) => (
                  <p key={l.id}>
                    {date(l.at)} {states[info(l).state]} {info(l).reason}
                  </p>
                ))}
              {manager && (pending || approved) && (
                <Form
                  fields={{
                    action: [
                      "تصمیم",
                      pending ? "approve" : "cancel",
                      pending
                        ? {
                            approve: "تأیید",
                            reject: "رد",
                            ...(r.kind === "expense"
                              ? { return: "برگشت برای اصلاح" }
                              : {}),
                          }
                        : { cancel: "لغو پرداخت نشده" },
                    ],
                    ...(d.category === "asset" && r.kind === "expense"
                      ? Object.fromEntries(
                          [
                            ["title", "نام دارایی"],
                            ["serial", "سریال"],
                            ["life", "عمر به ماه"],
                            ["residual", "ارزش اسقاط (تومان)"],
                          ].map(([k, t]) => [k, [t, "", "optional"]]),
                        )
                      : {}),
                    reason: "دلیل تصمیم",
                  }}
                  label="ثبت تصمیم"
                  submit={(p) => send(p.action, { ...p, ...ver(r) })}
                />
              )}
              {!manager && r.state === "returned" && (
                <Form
                  fields={{
                    note: "شرح اصلاحی",
                    image: ["رسید تازه", "", "file"],
                  }}
                  label="ارسال اصلاحیه"
                  submit={(p) => send("resubmit", { ...p, ...ver(r) })}
                />
              )}
              {!manager && pending && (
                <button
                  className="btn-secondary"
                  onClick={() => send("cancel", ver(r))}
                >
                  لغو درخواست
                </button>
              )}
              {manager && approved && r.kind !== "permission" && (
                <Form
                  fields={{
                    amount: "مبلغ پرداخت‌شده (تومان)",
                    at: "زمان شمسی مانند ۱۴۰۴/۰۱/۱۵ ۱۸:۳۰",
                    bank: "نام بانک مبدأ",
                    reference: "کد پیگیری",
                    image: ["رسید", "", "file"],
                    success: ["واریز دستی موفق بوده است", false, "check"],
                  }}
                  submit={(p) => send("proof", { ...p, ...ver(r) })}
                  label="ثبت پرداخت قطعی"
                />
              )}
            </details>
          );
        })}
      </Box>
      {manager &&
        v.decisions
          .filter((d: Row) => d.kind === "recovery" && d.state === "active")
          .map((d: Row) => (
            <Box key={d.id} title={"مانده مساعده " + money(info(d).amount)}>
              <Form
                fields={{ amount: "مبلغ برگشت", reason: "مرجع بانکی" }}
                label="ثبت بازیافت"
                submit={(p) =>
                  send("recover", { ...p, ...ver(d), owner: d.owner })
                }
              />
            </Box>
          ))}
      {manager &&
        v.decisions
          .filter((d: Row) => d.kind === "case" && d.state === "active")
          .map((d: Row) => (
            <Box
              key={d.id}
              title={
                "مغایرت تنخواه " +
                names[d.owner] +
                " • " +
                money(info(d).amount) +
                (info(d).gap ? " • کسری بررسی‌نشده " + money(info(d).gap) : "")
              }
            >
              <Form
                fields={{ reason: "مرجع بازگشت وجه به تنخواه" }}
                label="رفع مغایرت"
                submit={(p) =>
                  send("resolve", { ...p, ...ver(d), owner: d.owner })
                }
              />
            </Box>
          ))}
    </main>
  );
}
