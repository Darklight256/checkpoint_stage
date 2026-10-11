"use client";

import { useState, useTransition } from "react";
import { Modal } from "../Modal";
import { createCard, updateCard, deleteCard } from "@/actions/admin";
import { useRouter } from "next/navigation";
import { formatCardNumber, normalizeCardNumber, isValidCardNumber } from "@/lib/cards";
import { toPersianDigits } from "@/lib/format";

interface Card {
  id: string;
  cardNumber: string;
  holderName: string;
  bank: string | null;
  active: boolean;
}

function translateErr(e: unknown): string {
  const m = e instanceof Error ? e.message : "خطا";
  return (
    {
      INVALID_CARD: "شماره کارت باید ۱۶ رقم باشد",
      MISSING_HOLDER: "نام صاحب کارت را وارد کنید",
    }[m] ?? m
  );
}

export function CardManager({ cards }: { cards: Card[] }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Card | null>(null);
  const router = useRouter();

  return (
    <>
      <div className="flex justify-end">
        <button onClick={() => { setEditing(null); setOpen(true); }} className="btn-primary">+ کارت جدید</button>
      </div>

      {cards.length === 0 ? (
        <div className="card p-10 text-center text-fg-muted">هنوز کارتی اضافه نشده است.</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {cards.map((c) => (
            <div key={c.id} className={`card p-4 ${!c.active ? "opacity-60" : ""}`}>
              <div className="font-mono text-lg tracking-wider dir-ltr text-right">
                {toPersianDigits(formatCardNumber(c.cardNumber))}
              </div>
              <div className="text-sm text-fg-muted mt-1">
                {c.holderName}{c.bank ? ` — ${c.bank}` : ""}
              </div>
              <div className="flex items-center gap-2 mt-3">
                {!c.active && <span className="badge-danger text-xs">غیرفعال</span>}
                <button onClick={() => { setEditing(c); setOpen(true); }} className="btn-secondary text-xs">ویرایش</button>
                <DeleteButton id={c.id} />
              </div>
            </div>
          ))}
        </div>
      )}

      {open && (
        <CardForm
          card={editing}
          onClose={() => setOpen(false)}
          onSaved={() => { setOpen(false); router.refresh(); }}
        />
      )}
    </>
  );
}

function DeleteButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  function handle() {
    if (!confirm("این کارت حذف شود؟")) return;
    start(async () => { await deleteCard(id); router.refresh(); });
  }
  return <button onClick={handle} disabled={pending} className="btn-danger text-xs">حذف</button>;
}

function CardForm({ card, onClose, onSaved }: { card: Card | null; onClose: () => void; onSaved: () => void }) {
  const [pending, start] = useTransition();
  const [cardNumber, setCardNumber] = useState(card ? formatCardNumber(card.cardNumber) : "");
  const [holderName, setHolderName] = useState(card?.holderName ?? "");
  const [bank, setBank] = useState(card?.bank ?? "");
  const [active, setActive] = useState(card?.active ?? true);
  const [err, setErr] = useState<string | null>(null);

  const valid = isValidCardNumber(cardNumber) && holderName.trim().length > 0;

  function submit() {
    setErr(null);
    start(async () => {
      try {
        if (card) await updateCard(card.id, { cardNumber, holderName, bank, active });
        else await createCard({ cardNumber, holderName, bank });
        onSaved();
      } catch (e) {
        setErr(translateErr(e));
      }
    });
  }

  return (
    <Modal open onClose={onClose} title={card ? "ویرایش کارت" : "کارت جدید"} size="md">
      <div className="space-y-3">
        <div>
          <label className="label">شماره کارت (۱۶ رقم)</label>
          <input
            className="input dir-ltr text-right font-mono tracking-wider"
            inputMode="numeric"
            value={cardNumber}
            onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
            placeholder="۶۰۳۷ ۹۹۱۱ ۱۲۳۴ ۵۶۷۸"
          />
          <p className="text-xs text-fg-subtle mt-1">{toPersianDigits(normalizeCardNumber(cardNumber).length)} از ۱۶ رقم</p>
        </div>
        <div>
          <label className="label">نام صاحب کارت</label>
          <input className="input" value={holderName} onChange={(e) => setHolderName(e.target.value)} />
        </div>
        <div>
          <label className="label">بانک (اختیاری)</label>
          <input className="input" value={bank} onChange={(e) => setBank(e.target.value)} placeholder="مثلاً ملت" />
        </div>
        {card && (
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" />
            <span className="text-sm">فعال</span>
          </label>
        )}
        {err && <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{err}</div>}
        <div className="flex gap-2 pt-2">
          <button onClick={onClose} className="btn-secondary flex-1">انصراف</button>
          <button onClick={submit} disabled={pending || !valid} className="btn-primary flex-[2]">
            {pending ? "..." : "ذخیره"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
