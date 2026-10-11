"use client";

import { useState } from "react";
import { formatCardNumber } from "@/lib/cards";
import { toPersianDigits } from "@/lib/format";

export interface BankCardItem {
  id: string;
  cardNumber: string;
  holderName: string;
  bank: string | null;
}

export function BankCardsList({ cards }: { cards: BankCardItem[] }) {
  const [copied, setCopied] = useState<string | null>(null);

  if (cards.length === 0) {
    return (
      <div className="text-sm text-fg-muted text-center py-3">
        کارتی برای واریز ثبت نشده است. از پنل مدیریت اضافه کنید.
      </div>
    );
  }

  function copy(id: string, raw: string) {
    navigator.clipboard.writeText(raw);
    setCopied(id);
    setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
  }

  return (
    <div className="space-y-2">
      {cards.map((c) => (
        <div key={c.id} className="bg-bg-subtle rounded-xl p-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-base tracking-wider dir-ltr text-right">
              {toPersianDigits(formatCardNumber(c.cardNumber))}
            </div>
            <div className="text-xs text-fg-muted mt-0.5">
              {c.holderName}
              {c.bank ? ` — ${c.bank}` : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={() => copy(c.id, c.cardNumber)}
            className="btn-secondary text-xs shrink-0"
          >
            {copied === c.id ? "✓ کپی شد" : "کپی"}
          </button>
        </div>
      ))}
    </div>
  );
}
