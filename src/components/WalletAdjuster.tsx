"use client";

import { useState, useTransition } from "react";
import { adjustWallet } from "@/actions/customers";
import { useRouter } from "next/navigation";
import { formatToman } from "@/lib/format";

export function WalletAdjuster({ customerId }: { customerId: string }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(0);
  const [type, setType] = useState<"add" | "deduct">("add");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  function submit() {
    if (amount <= 0) return;
    const signed = type === "add" ? amount : -amount;
    start(async () => {
      await adjustWallet(customerId, signed, note || undefined);
      setOpen(false);
      setAmount(0);
      setNote("");
      router.refresh();
    });
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="btn-secondary w-full sm:w-auto">
        💰 شارژ / برداشت کیف پول
      </button>
    );
  }

  return (
    <div className="card p-4 space-y-3">
      <div className="flex gap-2">
        <button
          onClick={() => setType("add")}
          className={`btn flex-1 ${type === "add" ? "bg-success text-white" : "btn-secondary"}`}
        >
          شارژ
        </button>
        <button
          onClick={() => setType("deduct")}
          className={`btn flex-1 ${type === "deduct" ? "bg-danger text-white" : "btn-secondary"}`}
        >
          برداشت
        </button>
      </div>
      <input
        type="number"
        className="input"
        value={amount || ""}
        onChange={(e) => setAmount(Math.max(0, +e.target.value))}
        placeholder="مبلغ به تومان"
      />
      <div className="grid grid-cols-4 gap-1">
        {[50000, 100000, 200000, 500000].map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => setAmount(q)}
            className="btn-secondary text-xs"
          >
            {formatToman(q, { unit: false })}
          </button>
        ))}
      </div>
      <input
        type="text"
        className="input"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="یادداشت (اختیاری)"
      />
      <div className="flex gap-2">
        <button onClick={() => setOpen(false)} className="btn-ghost flex-1">
          انصراف
        </button>
        <button onClick={submit} disabled={pending || amount <= 0} className="btn-primary flex-[2]">
          {pending ? "..." : type === "add" ? "شارژ" : "برداشت"}
        </button>
      </div>
    </div>
  );
}
