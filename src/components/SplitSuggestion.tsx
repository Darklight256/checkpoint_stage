"use client";

import { useState } from "react";
import { calculateSplit } from "@/lib/pricing";
import { formatToman } from "@/lib/format";

interface Person {
  id: string;
  name: string;
}

interface Props {
  total: number;
  people: Person[];
}

export function SplitSuggestion({ total, people }: Props) {
  const [type, setType] = useState<"equal" | "percentage" | "manual">("equal");
  const [percents, setPercents] = useState<Record<string, number>>(() => {
    const each = people.length > 0 ? Math.round(100 / people.length) : 0;
    return Object.fromEntries(people.map((p) => [p.id, each]));
  });
  const [amounts, setAmounts] = useState<Record<string, number>>(() => {
    return Object.fromEntries(people.map((p) => [p.id, 0]));
  });

  if (people.length < 2) return null;

  const splits = calculateSplit({
    total,
    type,
    parts: people.map((p) => ({
      id: p.id,
      percent: percents[p.id],
      amount: amounts[p.id],
    })),
  });

  return (
    <div className="card p-5">
      <h3 className="font-semibold mb-3">پیشنهاد تقسیم هزینه</h3>

      <div className="grid grid-cols-3 gap-2 mb-4">
        {[
          { id: "equal", label: "مساوی" },
          { id: "percentage", label: "درصدی" },
          { id: "manual", label: "دستی" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setType(t.id as typeof type)}
            className={`btn ${type === t.id ? "bg-brand text-white" : "btn-secondary"} text-sm`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {people.map((p, i) => (
          <div key={p.id} className="flex items-center gap-3">
            <div className="flex-1 text-sm font-medium">{p.name}</div>
            {type === "percentage" && (
              <input
                type="number"
                className="input w-20 text-center"
                value={percents[p.id] ?? 0}
                onChange={(e) =>
                  setPercents({ ...percents, [p.id]: Math.max(0, +e.target.value) })
                }
              />
            )}
            {type === "manual" && (
              <input
                type="number"
                className="input w-32 text-left dir-ltr"
                value={amounts[p.id] || ""}
                onChange={(e) =>
                  setAmounts({ ...amounts, [p.id]: Math.max(0, +e.target.value) })
                }
              />
            )}
            <div className="text-sm font-bold tabular-nums text-brand min-w-[100px] text-left">
              {formatToman(splits[i]?.amount ?? 0, { unit: false })}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 pt-3 border-t border-border flex justify-between text-sm">
        <span className="text-fg-muted">جمع تقسیم:</span>
        <span className="font-bold tabular-nums">
          {formatToman(splits.reduce((acc, s) => acc + s.amount, 0))}
        </span>
      </div>
    </div>
  );
}
