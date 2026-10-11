"use client";

import { useState, useTransition } from "react";
import { Modal } from "../Modal";
import { createMenuItem, updateMenuItem } from "@/actions/admin";
import { useRouter } from "next/navigation";
import { formatToman } from "@/lib/format";

interface Item {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number | null;
  active: boolean;
}

const CATEGORIES = [
  { id: "drink", label: "نوشیدنی" },
  { id: "snack", label: "خوراکی" },
  { id: "other", label: "سایر" },
];

export function MenuManager({ items }: { items: Item[] }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Item | null>(null);
  const router = useRouter();

  return (
    <>
      <div className="flex justify-end">
        <button onClick={() => { setEditing(null); setOpen(true); }} className="btn-primary">
          + آیتم جدید
        </button>
      </div>

      {CATEGORIES.map((cat) => {
        const list = items.filter((i) => i.category === cat.id);
        if (list.length === 0) return null;
        return (
          <div key={cat.id} className="space-y-2">
            <h3 className="font-semibold text-sm text-fg-muted">{cat.label}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {list.map((m) => (
                <div key={m.id} className={`card p-4 ${!m.active ? "opacity-60" : ""}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium">{m.name}</div>
                      <div className="text-brand font-bold mt-1">
                        {formatToman(m.price)}
                      </div>
                      {m.stock != null && (
                        <div className="text-xs text-fg-muted mt-1">
                          موجودی: {m.stock}
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => { setEditing(m); setOpen(true); }}
                      className="btn-secondary text-xs"
                    >
                      ویرایش
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {items.length === 0 && (
        <div className="card p-10 text-center text-fg-muted">
          آیتمی در منو وجود ندارد. اولین آیتم را اضافه کنید.
        </div>
      )}

      {open && (
        <Form
          item={editing}
          onClose={() => setOpen(false)}
          onSaved={() => { setOpen(false); router.refresh(); }}
        />
      )}
    </>
  );
}

function Form({
  item,
  onClose,
  onSaved,
}: {
  item: Item | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [pending, start] = useTransition();
  const [name, setName] = useState(item?.name ?? "");
  const [category, setCategory] = useState(item?.category ?? "drink");
  const [price, setPrice] = useState(item?.price ?? 0);
  const [hasStock, setHasStock] = useState(item?.stock != null);
  const [stock, setStock] = useState(item?.stock ?? 0);
  const [active, setActive] = useState(item?.active ?? true);

  function submit() {
    start(async () => {
      const data = {
        name,
        category,
        price,
        stock: hasStock ? stock : null,
        active,
      };
      if (item) await updateMenuItem(item.id, data);
      else await createMenuItem({ name, category, price, stock: hasStock ? stock : undefined });
      onSaved();
    });
  }

  return (
    <Modal open onClose={onClose} title={item ? "ویرایش آیتم" : "آیتم جدید"} size="md">
      <div className="space-y-3">
        <div>
          <label className="label">نام</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label className="label">دسته‌بندی</label>
          <select
            className="select"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">قیمت (تومان)</label>
          <input
            type="number"
            className="input"
            value={price || ""}
            onChange={(e) => setPrice(+e.target.value || 0)}
          />
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={hasStock}
            onChange={(e) => setHasStock(e.target.checked)}
            className="h-4 w-4"
          />
          <span className="text-sm">پیگیری موجودی</span>
        </label>
        {hasStock && (
          <input
            type="number"
            className="input"
            value={stock || ""}
            onChange={(e) => setStock(+e.target.value || 0)}
            placeholder="تعداد موجود"
          />
        )}
        {item && (
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="h-4 w-4"
            />
            <span className="text-sm">فعال</span>
          </label>
        )}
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
