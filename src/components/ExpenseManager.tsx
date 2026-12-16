"use client";

import { useState, useTransition } from "react";
import { Modal } from "./Modal";
import { createExpense, deleteExpense } from "@/actions/admin";
import { useRouter } from "next/navigation";
import { formatToman } from "@/lib/format";
import { toJalaliDateTime } from "@/lib/jalali";

interface Expense {
  id: string;
  category: string;
  title: string;
  amount: number;
  description: string | null;
  paidAt: Date;
  createdBy: { fullName: string };
}

const CATEGORIES: Record<string, string> = {
  rent: "اجاره",
  internet: "اینترنت",
  salary: "حقوق پرسنل",
  game: "بازی/سخت‌افزار",
  utility: "آب و برق",
  other: "سایر",
};

interface Props {
  v2?:boolean;
  expenses: Expense[];
  monthTotal: number;
  allTimeTotal: number;
}

export function ExpenseManager({ v2,expenses, monthTotal, allTimeTotal }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="هزینه‌های این ماه" value={formatToman(monthTotal)} />
        <Stat label="مجموع کل" value={formatToman(allTimeTotal)} />
      </div>

      <div className="flex justify-end">
        <button onClick={() => setOpen(true)} className="btn-primary">
          + ثبت هزینه
        </button>
      </div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-bg-subtle text-fg-muted">
              <tr>
                <th className="text-right p-3 font-medium">عنوان</th>
                <th className="text-right p-3 font-medium">دسته</th>
                <th className="text-right p-3 font-medium">مبلغ</th>
                <th className="text-right p-3 font-medium">تاریخ</th>
                <th className="text-right p-3 font-medium">ثبت توسط</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {expenses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center p-10 text-fg-muted">
                    هزینه‌ای ثبت نشده
                  </td>
                </tr>
              ) : (
                expenses.map((e) => (
                  <tr key={e.id} className="border-t border-border">
                    <td className="p-3 font-medium">{e.title}</td>
                    <td className="p-3">
                      <span className="badge-muted">{CATEGORIES[e.category] ?? e.category}</span>
                    </td>
                    <td className="p-3 tabular-nums text-danger">
                      {formatToman(e.amount, { unit: false })}
                    </td>
                    <td className="p-3 text-fg-muted">{toJalaliDateTime(e.paidAt)}</td>
                    <td className="p-3 text-fg-muted">{e.createdBy.fullName}</td>
                    <td className="p-3">
                      {!v2&&<DeleteBtn id={e.id} />}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {open && <Form onClose={() => setOpen(false)} onSaved={() => setOpen(false)} />}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="text-2xl font-bold text-danger mt-1">{value}</div>
    </div>
  );
}

function DeleteBtn({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  function handle() {
    if (!confirm("هزینه حذف شود؟")) return;
    start(async () => {
      await deleteExpense(id);
      router.refresh();
    });
  }
  return (
    <button onClick={handle} disabled={pending} className="text-danger text-xs hover:underline">
      حذف
    </button>
  );
}

function Form({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [pending, start] = useTransition();
  const [category, setCategory] = useState("rent");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState(0);
  const [description, setDescription] = useState("");
  const router = useRouter();

  function submit() {
    start(async () => {
      await createExpense({ category, title, amount, description: description || undefined });
      onSaved();
      router.refresh();
    });
  }

  return (
    <Modal open onClose={onClose} title="ثبت هزینه" size="md">
      <div className="space-y-3">
        <div>
          <label className="label">دسته‌بندی</label>
          <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(CATEGORIES).map(([id, label]) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">عنوان</label>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <label className="label">مبلغ (تومان)</label>
          <input
            type="number"
            className="input"
            value={amount || ""}
            onChange={(e) => setAmount(+e.target.value || 0)}
          />
        </div>
        <div>
          <label className="label">توضیحات</label>
          <textarea
            className="textarea"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="flex gap-2 pt-2">
          <button onClick={onClose} className="btn-secondary flex-1">انصراف</button>
          <button
            onClick={submit}
            disabled={pending || !title || amount <= 0}
            className="btn-primary flex-[2]"
          >
            {pending ? "..." : "ثبت"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
