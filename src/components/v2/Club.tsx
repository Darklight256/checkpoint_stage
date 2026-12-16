"use client";
import { useState, useEffect } from "react";
import { Offers } from "./Offers";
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
import QRCode from "qrcode";
export function QR({ value }: { value: string }) {
  const [url, set] = useState("");
  useEffect(() => {
    QRCode.toDataURL(value, { width: 190 }).then(set);
  }, [value]);
  return (
    <div className="break-all text-center">
      {url && (
        <img className="mx-auto rounded-xl" src={url} alt="کد قابل اسکن" />
      )}
      <bdi className="select-all text-sm">{value}</bdi>
    </div>
  );
}
export function Club() {
  const { v, send, status } = useApi(true);
  const [tab, set] = useState("کیف پول"),
    [token, show] = useState<Row>(),
    [station, detail] = useState<Row>();
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.has("invite")) set("دوستان");
    if (q.has("device")) set("سالن");
    if ("serviceWorker" in navigator)
      navigator.serviceWorker
        .register("/club-sw.js", { scope: "/account/" })
        .catch(() => {});
  }, []);
  useEffect(() => {
    if (!token) return;
    const t = setTimeout(
      () => show(undefined),
      Math.max(0, +new Date(token.until) - Date.now()),
    );
    return () => clearTimeout(t);
  }, [token]);
  if (!v) return status;
  const docs = (kind: string) => v.docs.filter((r: Row) => r.kind === kind);
  const opts = Object.fromEntries(
    v.devices.map((d: Row) => [d.id, d.label + " • " + states[d.status]]),
  );
  const pref = info(v.member),
    query = new URLSearchParams(location.search);
  return (
    <main className="space-y-4 text-sm">
      <header className="p-5 rounded-2xl bg-slate-950 text-white space-y-3">
        <div className="flex justify-between">
          <h1 className="text-xl font-bold">باشگاه چک‌پوینت</h1>
          <b className="text-teal-300">{v.tier}</b>
        </div>
        <div>
          {fa(v.xp)} امتیاز XP{" "}
          {v.next && " • " + fa(v.next - v.xp) + " تا سطح بعد"}
        </div>
        <progress
          className="w-full accent-teal-400"
          value={v.xp}
          max={v.next || v.xp || 1}
        />
        <p>بازگشت خرید {fa(v.rate / 100)}٪</p>
      </header>
      {status}
      <Tabs
        names={["کیف پول", "جوایز", "سالن", "دوستان", "اشتراک و لیگ", "عضویت"]}
        active={tab}
        set={set}
      />
      {tab === "اشتراک و لیگ" && <Offers v={v} send={send} />}
      {(!v.member || tab === "عضویت") && (
        <Box title="رضایت عضویت و ثبت خرید">
          <Form
            fields={{
              alias: ["نام نمایشی", pref.alias],
              marketing: ["پیام تبلیغاتی", pref.marketing, "check"],
              public: ["نمایش نام و امتیاز در رتبه‌بندی", pref.public, "check"],
            }}
            label={v.member ? "ذخیره رضایت" : "عضویت با شماره تأییدشده"}
            submit={(p) => send("join", { ...p, version: v.member?.version })}
          />
        </Box>
      )}
      {tab === "کیف پول" && (
        <>
          <Stats
            items={{
              "اعتبار نقدی": money(v.paid),
              سکه: fa(v.promo / 1000),
              "هزینه واجد شرایط": money(v.spend),
            }}
          />
          {v.lots.map((l: Row) => (
            <p
              key={l.id}
              className={
                +new Date(l.expires) - Date.now() < 259200000
                  ? "text-warning"
                  : ""
              }
            >
              انقضای {fa(l.balance / 1000)} سکه در {date(l.expires)}
            </p>
          ))}
          {v.member && (
            <Box title="اجازه یک‌بار مصرف • سه دقیقه">
              <p>
                برای ثبت بازی بدون برداشت، هر دو سقف را صفر بگذارید. هر سکه هزار
                تومان است.
              </p>
              <Form
                fields={{
                  paid: ["حد برداشت نقدی (تومان)", 0],
                  promo: ["حد مصرف سکه (تومان)", 0],
                }}
                label="ساخت کد پرداخت"
                submit={(p) => send("qr", p, show)}
              />
              {token && <QR value={token.token} />}
            </Box>
          )}
          <Box title="پیام‌ها و خریدها">
            {!v.messages.length && !v.history.length && <Empty />}
            {v.messages.map((m: Row, i: number) => (
              <p key={i}>
                {date(m.due)} • {m.body}
              </p>
            ))}
            {v.history.map((s: Row) => (
              <p key={s.id}>
                {date(s.at)} • {money(s.net)} • پاداش محاسبه‌شده{" "}
                {money(s.reward)}
              </p>
            ))}
          </Box>
        </>
      )}
      {tab === "جوایز" && (
        <>
          {v.member && (
            <Box title="مزایای سطح من">
              <Stats
                items={{
                  "هدیه تولد مشروط به بودجه": money(v.perks.birthday),
                  "رزرو زودتر (روز)": fa(v.perks.advanceDays),
                  "اولویت انتظار": fa(v.perks.priority),
                  "مهمان در ماه": fa(v.perks.guests),
                  "ورود مسابقه در ماه": fa(v.perks.entries),
                }}
              />
              {(v.perks.guests > 0 || v.perks.entries > 0) && (
                <Form
                  fields={{
                    type: [
                      "نوع",
                      "",
                      {
                        ...(v.perks.guests ? { guests: "مهمان" } : {}),
                        ...(v.perks.entries ? { entries: "ورود مسابقه" } : {}),
                      },
                    ],
                    note: "نام مهمان یا عنوان مسابقه",
                  }}
                  label="درخواست از سالن"
                  submit={(p) => send("perk", p)}
                />
              )}
              {docs("service")
                .filter((r: Row) => info(r).type)
                .map((r: Row) => (
                  <p key={r.id}>
                    {info(r).title} • {states[r.state]} • {date(r.at)}
                  </p>
                ))}
            </Box>
          )}
          <Box title="مأموریت‌ها و نشان‌ها">
            {!docs("rule").length && <Empty />}
            {v.docs
              .filter((r: Row) =>
                ["rule", "badge", "xp", "minutes", "coins"].includes(r.kind),
              )
              .map((r: Row) => (
                <p key={r.id}>
                  {info(r).title} • {fa(info(r).amount)} • {states[r.state]}{" "}
                  {r.kind === "rule" && (
                    <span className="block">
                      از {date(r.at)} • {fa(info(r).from)} تا {fa(info(r).to)} •
                      ظرفیت {fa(info(r).stock)}{" "}
                      {info(r).kind === "coins" &&
                        (info(r).guaranteed
                          ? "• بودجه رزرو شده"
                          : "• صدور وابسته به بودجه آزاد است")}
                    </span>
                  )}
                  {r.until && date(r.until)}
                  {r.kind === "minutes" && r.state === "active" && (
                    <span className="block break-all">
                      شناسه تسویه <bdi>{r.id}</bdi> • مانده{" "}
                      {fa(info(r).remaining ?? info(r).amount)} دقیقه
                    </span>
                  )}
                </p>
              ))}
          </Box>
          <Box title="فروشگاه">
            {!docs("shop").length && <Empty />}
            {docs("shop").map((r: Row) => (
              <button
                className="btn-secondary"
                key={r.id}
                disabled={!info(r).stock}
                onClick={() => send("redeem", ver(r))}
              >
                {info(r).title} • {fa(info(r).price / 1000)} سکه
              </button>
            ))}
            {docs("order").map((r: Row) => (
              <p key={r.id}>
                {info(r).title} • {states[r.state]}{" "}
                {r.state === "active" && (
                  <button
                    className="btn-ghost"
                    onClick={() => send("order", { ...ver(r), cancel: true })}
                  >
                    لغو
                  </button>
                )}
              </p>
            ))}
          </Box>
        </>
      )}
      {tab === "سالن" && v.member && (
        <Box title="فهرست انتظار">
          <Form
            fields={{
              device: ["دستگاه", "", opts],
              date: "تاریخ شمسی",
              hour: "ساعت",
            }}
            label="ثبت درخواست"
            submit={(p) => send("waitlist", p)}
          />
        </Box>
      )}
      {tab === "سالن" && (
        <>
          <Box title="وضعیت دستگاه‌ها">
            <Stats
              items={Object.fromEntries(
                v.devices.map((d: Row) => [d.label, states[d.status]]),
              )}
            />
            <a href="/reserve" className="btn-primary">
              بازی‌ها، قیمت و رزرو
            </a>
            <Form
              fields={{
                device: ["دستگاه من", query.get("device"), opts],
                request: [
                  "درخواست",
                  "",
                  {
                    "": "مشاهده",
                    تمدید: "درخواست تمدید بازی بدون رزرو",
                    کمک: "کمک",
                    تقسیم: "تقسیم",
                    منو: "منو",
                  },
                ],
              }}
              label="بررسی نشست من"
              submit={(p) => send("station", p, detail)}
            />
            {station && (
              <>
                <p>
                  {fa(station.minutes)} دقیقه • {money(station.total)}
                </p>
                {station.extension && (
                  <button
                    className="btn-primary"
                    onClick={() =>
                      send(
                        "station",
                        {
                          device: station.device,
                          extend: station.extension.hash,
                          nonce: crypto.randomUUID(),
                        },
                        () => detail(undefined),
                      )
                    }
                  >
                    درخواست تمدید یک ساعت با برآورد{" "}
                    {money(station.extension.price)}
                  </button>
                )}
                {station.combos.map((r: Row) => (
                  <button
                    key={r.id}
                    className="btn-secondary"
                    onClick={() =>
                      send(
                        "requestCombo",
                        { ...ver(r), price: r.price, session: station.session },
                        () => detail(undefined),
                      )
                    }
                  >
                    درخواست {r.title} • {r.names.join(" و ")} • {money(r.price)}
                  </button>
                ))}
                {station.menu.map((m: Row) => (
                  <p key={m.name}>
                    {m.name} • {money(m.price)}
                  </p>
                ))}
              </>
            )}
          </Box>
          <Box title="بازخورد">
            <Form
              fields={{ score: ["امتیاز از پنج", 5], text: "نظر شما" }}
              label="ثبت"
              submit={(p) => send("feedback", p)}
            />
          </Box>
        </>
      )}
      {tab === "دوستان" && v.member && (
        <>
          <Box title="دعوت دوست">
            <QR value={location.origin + "/account/club?invite=" + v.id} />
            <Form
              fields={{ inviter: ["شناسه دعوت‌کننده", query.get("invite")] }}
              label="پذیرش دعوت"
              submit={(p) => send("refer", p)}
            />
          </Box>
          <Box title="تیم من">
            <Form
              fields={{ title: "نام تیم" }}
              label="ساخت تیم"
              submit={(p) => send("team", p)}
            />
            {v.teams.map((t: Row) => (
              <p key={t.id} className="break-all">
                {info(t).title} • {fa(info(t).members.length)} نفر • شناسه{" "}
                {t.id} • کد {info(t).code}
              </p>
            ))}
            <Form
              fields={{ id: "شناسه تیم", code: "کد دعوت" }}
              label="پیوستن"
              submit={(p) => send("accept", p)}
            />
          </Box>
          <Box title="رزرو گروهی و سهم بازی">
            <a className="text-brand" href="/reserve">
              رزرو چندنفره سالن
            </a>
            <p>
              کاپیتان می‌تواند رزرو قطعی خود را به تیم پیشنهاد کند. هر بازیکن
              حاضر باید سهم مساوی خود را جداگانه تأیید کند. پرداخت فقط با اجازه
              پرداخت‌کننده انجام می‌شود.
            </p>
            {v.bookings.length > 0 &&
              v.teams.some((t: Row) => t.owner === v.id) && (
                <Form
                  fields={{
                    reservation: [
                      "رزرو",
                      "",
                      Object.fromEntries(
                        v.bookings.map((b: Row) => [
                          b.id,
                          b.device.label +
                            " • " +
                            new Date(b.scheduledFor).toLocaleString("fa-IR", {
                              timeZone: "Asia/Tehran",
                            }),
                        ]),
                      ),
                    ],
                    team: [
                      "تیم",
                      "",
                      Object.fromEntries(
                        v.teams
                          .filter((t: Row) => t.owner === v.id)
                          .map((t: Row) => [t.id, info(t).title]),
                      ),
                    ],
                  }}
                  label="دعوت از تیم"
                  submit={(p) => send("shareBooking", p)}
                />
              )}
            {!v.groups.length && <Empty />}
            {v.groups.map((b: Row) => (
              <div className="space-y-2 border-t pt-2" key={b.id}>
                <p>
                  {info(v.teams.find((t: Row) => t.id === b.team)).title} •{" "}
                  {b.device.label} •{" "}
                  {new Date(b.scheduledFor).toLocaleString("fa-IR", {
                    timeZone: "Asia/Tehran",
                  })}
                </p>
                <p>
                  {fa(b.count)} از {fa(b.numberOfPlayers)} نفر
                </p>
                <button
                  className="btn-secondary"
                  disabled={!b.accepted && b.count >= b.numberOfPlayers}
                  onClick={() =>
                    send("joinBooking", {
                      reservation: b.id,
                      version: b.version,
                      accept: !b.accepted,
                    })
                  }
                >
                  {b.accepted ? "انصراف از سهم" : "تأیید سهم مساوی من"}
                </button>
              </div>
            ))}
          </Box>
          <Box title="رتبه‌بندی داوطلبانه">
            {v.leaderboard.map((m: Row, i: number) => (
              <p key={i}>
                {m.alias} • {fa(m.xp)}
              </p>
            ))}
          </Box>
        </>
      )}
    </main>
  );
}
