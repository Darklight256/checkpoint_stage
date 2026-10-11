"use client";

import { useState, useTransition } from "react";
import { Modal } from "../Modal";
import { createTariff, updateTariff, deleteTariff } from "@/actions/admin";
import { useRouter } from "next/navigation";
import { formatToman, toPersianDigits } from "@/lib/format";
import { jalaliDayName } from "@/lib/jalali";

interface TimeRule {
  name: string;
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  multiplier: number;
}

interface Tariff {
  id: string;
  name: string;
  isDefault: boolean;
  active: boolean;
  hourlyRate: number;
  minimumCharge: number;
  billingUnit: number;
  roundingRule: string;
  extraPersonRate: number;
  pricingMode: string;
  perPersonRates: number[];
  timeRules: TimeRule[];
  categoryRates: Record<string, number>;
}

const ROUNDING: Record<string, string> = {
  up: "به بالا",
  down: "به پایین",
  nearest: "نزدیک‌ترین",
};

// Mirror of pricing.applyRounding for the live preview.
function roundExample(minutes: number, unit: number, rule: string): number {
  if (unit <= 0) return Math.round(minutes);
  const ratio = minutes / unit;
  const units =
    rule === "up" ? Math.ceil(ratio) : rule === "down" ? Math.floor(ratio) : Math.round(ratio);
  return units * unit;
}

export function TariffManager({ tariffs }: { tariffs: Tariff[] }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Tariff | null>(null);
  const router = useRouter();

  return (
    <>
      <div className="flex justify-end mb-3">
        <button onClick={() => { setEditing(null); setOpen(true); }} className="btn-primary">
          + تعرفه جدید
        </button>
      </div>

      <div className="space-y-3">
        {tariffs.length === 0 && (
          <div className="card p-10 text-center text-fg-muted">
            تعرفه‌ای تعریف نشده. اولین تعرفه را اضافه کنید.
          </div>
        )}
        {tariffs.map((t) => (
          <div key={t.id} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-lg">{t.name}</h3>
                  {t.isDefault && <span className="badge-success">پیش‌فرض</span>}
                  {t.pricingMode === "tiered" && <span className="badge-info">نرخ پلکانی</span>}
                  {!t.active && <span className="badge-danger">غیرفعال</span>}
                </div>
                <div className="text-sm text-fg-muted mt-0.5">
                  {t.pricingMode === "tiered" && t.perPersonRates.length > 0 ? (
                    <>نفر اول {formatToman(t.perPersonRates[0])} / ساعت</>
                  ) : (
                    <>{formatToman(t.hourlyRate)} / ساعت</>
                  )}
                  {" • "}گرد کردن: {ROUNDING[t.roundingRule] ?? t.roundingRule} • هر{" "}
                  {toPersianDigits(t.billingUnit)} دقیقه
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => { setEditing(t); setOpen(true); }}
                  className="btn-secondary text-sm"
                >
                  ویرایش
                </button>
                <DeleteButton id={t.id} />
              </div>
            </div>

            {t.pricingMode === "tiered" && t.perPersonRates.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {t.perPersonRates.map((r, i) => (
                  <span key={i} className="badge-muted">
                    نفر {toPersianDigits(i + 1)}
                    {i === t.perPersonRates.length - 1 ? "+" : ""}: {formatToman(r)}/س
                  </span>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 text-sm">
              <Stat label="حداقل هزینه" value={formatToman(t.minimumCharge, { unit: false })} />
              {t.pricingMode === "tiered" ? (
                <Stat label="حالت قیمت" value="پلکانی" />
              ) : (
                <Stat label="نفر اضافه" value={formatToman(t.extraPersonRate, { unit: false })} />
              )}
              <Stat label="ضریب VIP" value={t.categoryRates.vip ? `× ${t.categoryRates.vip}` : "—"} />
              <Stat label="قواعد زمانی" value={t.timeRules.length > 0 ? `${toPersianDigits(t.timeRules.length)} قاعده` : "—"} />
            </div>

            {t.timeRules.length > 0 && (
              <div className="mt-3 pt-3 border-t border-border space-y-1.5">
                {t.timeRules.map((r, i) => (
                  <div key={i} className="text-xs flex flex-wrap items-center gap-2">
                    <span className="badge-warning">{r.name}</span>
                    <span className="text-fg-muted">
                      {r.daysOfWeek.map((d) => jalaliDayName(d)).join("، ")}
                    </span>
                    <span className="text-fg-muted dir-ltr">
                      {r.startTime} → {r.endTime}
                    </span>
                    <span className="font-medium text-warning">× {r.multiplier}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {open && (
        <TariffForm
          tariff={editing}
          onClose={() => setOpen(false)}
          onSaved={() => { setOpen(false); router.refresh(); }}
        />
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-bg-subtle rounded-lg px-3 py-2">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="font-medium tabular-nums">{value}</div>
    </div>
  );
}

function DeleteButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  function handle() {
    if (!confirm("این تعرفه غیرفعال شود؟")) return;
    start(async () => {
      await deleteTariff(id);
      router.refresh();
    });
  }
  return (
    <button onClick={handle} disabled={pending} className="btn-danger text-sm">
      حذف
    </button>
  );
}

function TariffForm({
  tariff,
  onClose,
  onSaved,
}: {
  tariff: Tariff | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [pending, start] = useTransition();
  const [name, setName] = useState(tariff?.name ?? "");
  const [pricingMode, setPricingMode] = useState(tariff?.pricingMode ?? "flat");
  const [hourlyRate, setHourlyRate] = useState(tariff?.hourlyRate ?? 80000);
  const [minimumCharge, setMinimumCharge] = useState(tariff?.minimumCharge ?? 20000);
  const [billingUnit, setBillingUnit] = useState(tariff?.billingUnit ?? 15);
  const [roundingRule, setRoundingRule] = useState(tariff?.roundingRule ?? "up");
  const [extraPersonRate, setExtraPersonRate] = useState(tariff?.extraPersonRate ?? 20000);
  const [perPersonRates, setPerPersonRates] = useState<number[]>(
    tariff?.perPersonRates && tariff.perPersonRates.length > 0
      ? tariff.perPersonRates
      : [120000, 100000],
  );
  const [vipMultiplier, setVipMultiplier] = useState(tariff?.categoryRates?.vip ?? 1.2);
  const [isDefault, setIsDefault] = useState(tariff?.isDefault ?? false);
  const [timeRules, setTimeRules] = useState<TimeRule[]>(tariff?.timeRules ?? []);

  const example = roundExample(65, billingUnit, roundingRule);

  function submit() {
    start(async () => {
      const payload = {
        name,
        hourlyRate,
        minimumCharge,
        billingUnit,
        roundingRule,
        extraPersonRate,
        pricingMode,
        perPersonRates: pricingMode === "tiered" ? perPersonRates.filter((r) => r > 0) : [],
        categoryRates: { normal: 1, vip: vipMultiplier },
        timeRules,
        isDefault,
      };
      if (tariff) await updateTariff(tariff.id, payload);
      else await createTariff(payload);
      onSaved();
    });
  }

  function addRule() {
    setTimeRules([
      ...timeRules,
      { name: "ساعات شلوغ", daysOfWeek: [3, 4, 5, 6], startTime: "20:00", endTime: "23:59", multiplier: 1.3 },
    ]);
  }
  function updateRule(i: number, patch: Partial<TimeRule>) {
    setTimeRules(timeRules.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  }
  function removeRule(i: number) {
    setTimeRules(timeRules.filter((_, idx) => idx !== i));
  }

  return (
    <Modal open onClose={onClose} title={tariff ? "ویرایش تعرفه" : "تعرفه جدید"} size="lg">
      <div className="space-y-4">
        <div>
          <label className="label">نام تعرفه</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        {/* Pricing mode */}
        <div>
          <label className="label">نحوه قیمت‌گذاری بر اساس تعداد نفرات</label>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPricingMode("flat")}
              className={`btn ${pricingMode === "flat" ? "bg-brand text-white" : "btn-secondary"} flex-col h-auto py-2`}
            >
              <span className="text-sm font-medium">ساده</span>
              <span className="text-xs opacity-80">نرخ ثابت + نفر اضافه</span>
            </button>
            <button
              type="button"
              onClick={() => setPricingMode("tiered")}
              className={`btn ${pricingMode === "tiered" ? "bg-brand text-white" : "btn-secondary"} flex-col h-auto py-2`}
            >
              <span className="text-sm font-medium">پلکانی (هر نفر نرخ جدا)</span>
              <span className="text-xs opacity-80">نفر اول ۱۲۰، نفر دوم ۱۰۰ هزار…</span>
            </button>
          </div>
        </div>

        {pricingMode === "tiered" ? (
          <div className="card p-3 bg-bg-subtle space-y-2">
            <div className="flex items-center justify-between">
              <label className="label mb-0">نرخ ساعتی هر نفر (تومان)</label>
              <button
                type="button"
                className="btn-secondary text-xs"
                onClick={() => setPerPersonRates([...perPersonRates, perPersonRates[perPersonRates.length - 1] ?? 80000])}
              >
                + نفر
              </button>
            </div>
            {perPersonRates.map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-sm text-fg-muted w-20 shrink-0">
                  نفر {toPersianDigits(i + 1)}
                  {i === perPersonRates.length - 1 ? " به بعد" : ""}
                </span>
                <input
                  type="number"
                  className="input"
                  value={r || ""}
                  onChange={(e) =>
                    setPerPersonRates(perPersonRates.map((x, idx) => (idx === i ? +e.target.value || 0 : x)))
                  }
                />
                {perPersonRates.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPerPersonRates(perPersonRates.filter((_, idx) => idx !== i))}
                    className="btn-icon h-9 w-9 text-danger shrink-0"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            <p className="text-xs text-fg-subtle">
              مثال: نفر اول {formatToman(perPersonRates[0] ?? 0)} و نفر دوم{" "}
              {formatToman(perPersonRates[1] ?? perPersonRates[0] ?? 0)} در ساعت. آخرین نرخ برای نفرات بعدی هم اعمال می‌شود.
            </p>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">{pricingMode === "tiered" ? "نرخ مبنا (ساعت)" : "نرخ ساعتی (تومان)"}</label>
            <input type="number" className="input" value={hourlyRate || ""} onChange={(e) => setHourlyRate(+e.target.value || 0)} />
          </div>
          <div>
            <label className="label">حداقل هزینه (تومان)</label>
            <input type="number" className="input" value={minimumCharge || ""} onChange={(e) => setMinimumCharge(+e.target.value || 0)} />
          </div>
          <div>
            <label className="label">واحد محاسبه (دقیقه)</label>
            <select className="select" value={billingUnit} onChange={(e) => setBillingUnit(+e.target.value)}>
              <option value={1}>۱ دقیقه (دقیق)</option>
              <option value={5}>۵ دقیقه</option>
              <option value={10}>۱۰ دقیقه</option>
              <option value={15}>۱۵ دقیقه</option>
              <option value={30}>۳۰ دقیقه</option>
              <option value={60}>۶۰ دقیقه</option>
            </select>
          </div>
          <div>
            <label className="label">روش گرد کردن زمان</label>
            <select className="select" value={roundingRule} onChange={(e) => setRoundingRule(e.target.value)}>
              <option value="up">به بالا</option>
              <option value="down">به پایین</option>
              <option value="nearest">نزدیک‌ترین</option>
            </select>
          </div>
          {pricingMode === "flat" && (
            <div>
              <label className="label">هزینه نفر اضافه (در ساعت)</label>
              <input type="number" className="input" value={extraPersonRate || ""} onChange={(e) => setExtraPersonRate(+e.target.value || 0)} />
            </div>
          )}
          <div>
            <label className="label">ضریب VIP</label>
            <input type="number" step="0.05" className="input" value={vipMultiplier} onChange={(e) => setVipMultiplier(+e.target.value)} />
          </div>
        </div>

        {/* Live rounding example */}
        <div className="bg-info/10 text-info rounded-xl px-3 py-2 text-sm">
          مثال گرد کردن: بازی {toPersianDigits(65)} دقیقه‌ای → محاسبه‌ی{" "}
          <span className="font-bold">{toPersianDigits(example)} دقیقه</span>
        </div>

        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="h-4 w-4" />
          <span className="text-sm">تعرفه پیش‌فرض</span>
        </label>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="label mb-0">قواعد زمانی (تعرفه ساعات خاص)</label>
            <button type="button" onClick={addRule} className="btn-secondary text-xs">+ افزودن</button>
          </div>
          <div className="space-y-3">
            {timeRules.map((r, i) => (
              <div key={i} className="card p-3 space-y-2 bg-bg-subtle">
                <div className="flex items-center gap-2">
                  <input className="input text-sm" value={r.name} onChange={(e) => updateRule(i, { name: e.target.value })} />
                  <button onClick={() => removeRule(i)} className="btn-icon h-8 w-8 text-danger">✕</button>
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  {Array.from({ length: 7 }, (_, d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        updateRule(i, {
                          daysOfWeek: r.daysOfWeek.includes(d)
                            ? r.daysOfWeek.filter((x) => x !== d)
                            : [...r.daysOfWeek, d],
                        })
                      }
                      className={`badge cursor-pointer ${r.daysOfWeek.includes(d) ? "bg-brand text-white" : "bg-bg-card text-fg-muted"}`}
                    >
                      {jalaliDayName(d).slice(0, 2)}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-xs text-fg-muted">از</label>
                    <input type="time" className="input text-sm dir-ltr" value={r.startTime} onChange={(e) => updateRule(i, { startTime: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-fg-muted">تا</label>
                    <input type="time" className="input text-sm dir-ltr" value={r.endTime} onChange={(e) => updateRule(i, { endTime: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs text-fg-muted">ضریب</label>
                    <input type="number" step="0.05" className="input text-sm" value={r.multiplier} onChange={(e) => updateRule(i, { multiplier: +e.target.value })} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-2 pt-2">
          <button onClick={onClose} className="btn-secondary flex-1">انصراف</button>
          <button onClick={submit} disabled={pending || !name} className="btn-primary flex-[2]">
            {pending ? "..." : "ذخیره"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
