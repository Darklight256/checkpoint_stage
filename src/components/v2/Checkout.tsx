"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Form, Row, useApi, money } from "./common";
export function Checkout({ invoiceId }: { invoiceId: string }) {
  const { send, status, v } = useApi(false, "section=checkout");
  const router = useRouter();
  const [q, set] = useState<Row>();
  if (!v) return null;
  return (
    <details className="card p-3 space-y-3">
      <summary className="cursor-pointer text-brand">
        تسویه باشگاه • کد مشتری
      </summary>
      {status}
      <Form
        fields={{
          token: "کد یک‌بار مصرف پرداخت‌کننده",
          benefit: ["شناسه اختیاری مزیت", "", "optional"],
        }}
        label="استعلام"
        submit={(p) =>
          send("quote", { ...p, invoiceId }, (r) => set({ ...p, ...r }))
        }
      />
      {q && (
        <>
          <p>
            {q.tier} • مانده {money(q.due)} • حداکثر سکه {money(q.limit)} • نقدی
            مجاز {money(q.credit)}
          </p>
          <p>
            بدون فهرست، فقط پرداخت‌کننده امتیاز می‌گیرد. برای تقسیم، هر خط کد
            بازیکن و در صورت نیاز سهم با فاصله باشد.
          </p>
          <Form
            key={q.hash}
            fields={{
              ...(q.group
                ? {
                    team: [
                      "حضور " +
                        Number(q.group.count).toLocaleString("fa-IR") +
                        " بازیکن تیم " +
                        q.group.title +
                        " و تقسیم مساوی را تأیید می‌کنم",
                      false,
                      "check",
                    ] as [string, boolean, "check"],
                  }
                : {}),
              game: ["نام بازی", "", "optional"],
              promo: ["سکه (تومان)", 0],
              paid: ["اعتبار (تومان)", 0],
              cash: ["نقد دریافتی (تومان)", q.due],
              mode: [
                "تقسیم",
                "equal",
                { equal: "مساوی", manual: "مبلغ", percentage: "درصد" },
              ],
              players: ["کدهای بازیکنان", "", "optional"],
            }}
            label="تأیید و تسویه"
            submit={(p) =>
              send(
                "settle",
                {
                  ...p,
                  invoiceId,
                  hash: q.hash,
                  token: q.token,
                  benefit: q.benefit?.id || q.benefit,
                  parts: p.players.trim()
                    ? p.players
                        .trim()
                        .split(/[,،\n]+/)
                        .map((s: string) => {
                          const [token, weight] = s.trim().split(/\s+/);
                          return { token, weight };
                        })
                    : [],
                },
                () => router.refresh(),
              )
            }
          />
        </>
      )}
    </details>
  );
}
