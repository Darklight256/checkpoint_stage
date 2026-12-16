"use client";
import {
  Box,
  Form,
  Empty,
  Row,
  states,
  info,
  date,
  money,
  fa,
  ver,
  Send,
} from "./common";
export function Offers({
  v,
  send,
  manager = false,
}: {
  v: Row;
  send: Send;
  manager?: boolean;
}) {
  const docs = (kind: string) => v.docs.filter((r: Row) => r.kind === kind);
  const choices = (kind: string) =>
    Object.fromEntries(docs(kind).map((r: Row) => [r.id, info(r).title]));
  return (
    <>
      {manager && (
        <>
          <Box title="اشتراک جدید • فروش از اعتبار نقدی">
            <Form
              fields={{
                title: "عنوان",
                type: [
                  "نوع",
                  "ماهانه",
                  { دانشجویی: "دانشجویی", ماهانه: "ماهانه", گروهی: "گروهی" },
                ],
                price: "مبلغ به تومان",
                minutes: "دقیقه بازی",
                stock: "ظرفیت",
                days: "روز اعتبار",
                start: "شروع فروش شمسی",
                end: "پایان فروش شمسی",
              }}
              label="ثبت طرح"
              submit={(p) => send("pass", p)}
            />
          </Box>
          <Box title="تخفیف محدود">
            <Form
              fields={{
                title: "عنوان",
                rate: "نرخ در ده‌هزار",
                stock: "ظرفیت",
                start: "شروع شمسی",
                end: "پایان شمسی",
                from: ["از ساعت", 12],
                to: ["تا ساعت", 15],
                student: ["فقط دانشجویان", true, "check"],
              }}
              label="ثبت پیشنهاد"
              submit={(p) => send("offer", p)}
            />
            <Form
              fields={{
                owner: "شناسه عضو",
                reason: "مرجع بررسی",
                verified: ["دانشجو", true, "check"],
              }}
              label="ثبت وضعیت"
              submit={(p) => send("student", p)}
            />
          </Box>
          <Box title="مسابقات">
            <Form
              fields={{ title: "نام لیگ" }}
              label="افزودن لیگ"
              submit={(p) => send("league", p)}
            />
            <Form
              fields={{
                league: ["لیگ", "", choices("league")],
                home: ["تیم میزبان", "", choices("team")],
                away: ["تیم مهمان", "", choices("team")],
                date: "تاریخ شمسی",
              }}
              label="ثبت مسابقه"
              submit={(p) => send("fixture", p)}
            />
          </Box>
        </>
      )}
      <Box title="اشتراک‌ها و تخفیف‌ها">
        {![...docs("pass"), ...docs("offer"), ...docs("ticket")].length && (
          <Empty />
        )}
        {[
          ...docs("pass"),
          ...docs("offer"),
          ...docs("ticket"),
          ...docs("minutes"),
        ].map((d) => {
          const x = info(d);
          return (
            <details key={d.id}>
              <summary>
                {x.title} • {states[d.state] || "مصرف‌شده"}{" "}
                {d.until && "تا " + date(d.until)}
              </summary>
              {d.kind === "pass" && (
                <p>
                  {fa(x.minutes)} دقیقه • {money(x.price)} • ظرفیت {fa(x.stock)}
                </p>
              )}
              {d.kind === "offer" && (
                <p>
                  {fa(x.rate / 100)}٪ • {fa(x.from)} تا {fa(x.to)}{" "}
                  {x.student && "• دانشجویی"}
                </p>
              )}
              {d.kind === "ticket" && <p>{fa(x.remaining)} دقیقه باقی‌مانده</p>}
              {manager ? (
                <button
                  className="btn-secondary"
                  onClick={() => send("pause", ver(d))}
                >
                  {d.state === "active" ? "توقف" : "فعال کردن"}
                </button>
              ) : d.kind === "pass" ? (
                <Form
                  fields={{
                    confirm: [
                      "برداشت " + money(x.price) + " از اعتبار نقدی",
                      false,
                      "check",
                    ],
                  }}
                  label="خرید قطعی"
                  submit={(p) =>
                    send("buy", { ...p, ...ver(d), price: x.price })
                  }
                />
              ) : (
                <p className="break-all">
                  شناسه مزیت برای تسویه حضوری • {d.id}
                </p>
              )}
            </details>
          );
        })}
      </Box>
      <Box title="برنامه و نتایج لیگ">
        {!docs("fixture").length && <Empty />}
        {docs("fixture").map((d: Row) => (
          <div key={d.id}>
            <p>
              {info(d).title} • {date(d.at)}
            </p>
            {d.state === "finished"
              ? fa(info(d).homeScore) + " – " + fa(info(d).awayScore)
              : manager && (
                  <Form
                    fields={{ home: "امتیاز میزبان", away: "امتیاز مهمان" }}
                    label="تأیید نتیجه"
                    submit={(p) => send("result", { ...p, ...ver(d) })}
                  />
                )}
          </div>
        ))}
      </Box>
      {!manager &&
        v.teams.map((d: Row) => {
          const x = v.teamStatus.find((t: Row) => t.id === d.id);
          return (
            <Box key={d.id} title={info(d).title}>
              <p>
                بازی گروه {fa(x.visits)} • هدف{" "}
                {info(d).goal ? fa(info(d).goal) : "تعیین نشده"}
              </p>
              {x.captain && (
                <Form
                  fields={{ goal: "هدف تعداد دیدار" }}
                  label="ذخیره هدف"
                  submit={(p) => send("goal", { ...p, ...ver(d) })}
                />
              )}
            </Box>
          );
        })}
    </>
  );
}
