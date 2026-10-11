"use client";

import { useState, useTransition } from "react";
import { addMenuOrder, removeMenuOrder } from "@/actions/sessions";
import { useRouter } from "next/navigation";
import { formatToman } from "@/lib/format";
import { Modal } from "./Modal";

interface MenuItem {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number | null;
}

interface Order {
  id: string;
  menuItem: { name: string };
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface Props {
  sessionId: string;
  menuItems: MenuItem[];
  orders: Order[];
}

export function AddMenuOrder({ sessionId, menuItems, orders }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [filter, setFilter] = useState<"all" | "drink" | "snack" | "other">("all");

  const filtered = menuItems.filter((m) =>
    filter === "all" ? true : m.category === filter,
  );

  function add(item: MenuItem) {
    start(async () => {
      await addMenuOrder({ sessionId, menuItemId: item.id, quantity: 1 });
      router.refresh();
    });
  }

  function remove(orderId: string) {
    start(async () => {
      await removeMenuOrder(orderId);
      router.refresh();
    });
  }

  const total = orders.reduce((acc, o) => acc + o.totalPrice, 0);

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold">بوفه</h3>
        <button
          onClick={() => setOpen(true)}
          className="btn-secondary text-sm"
          disabled={menuItems.length === 0}
        >
          + افزودن
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="text-sm text-fg-muted text-center py-4">سفارشی ثبت نشده</div>
      ) : (
        <div className="space-y-2">
          {orders.map((o) => (
            <div key={o.id} className="flex items-center justify-between text-sm">
              <div className="flex-1 min-w-0">
                <span className="font-medium">{o.menuItem.name}</span>
                <span className="text-fg-muted mr-2">× {o.quantity}</span>
              </div>
              <div className="font-medium tabular-nums">{formatToman(o.totalPrice, { unit: false })}</div>
              <button
                onClick={() => remove(o.id)}
                disabled={pending}
                className="btn-icon h-7 w-7 text-fg-muted hover:text-danger"
                aria-label="حذف"
              >
                ✕
              </button>
            </div>
          ))}
          <div className="border-t border-border pt-2 flex justify-between text-sm font-semibold">
            <span>جمع بوفه:</span>
            <span className="text-brand">{formatToman(total)}</span>
          </div>
        </div>
      )}

      {open && (
        <Modal open onClose={() => setOpen(false)} title="افزودن از بوفه" size="md">
          <div className="space-y-4">
            <div className="flex gap-2 overflow-x-auto pb-1">
              {[
                { id: "all", label: "همه" },
                { id: "drink", label: "نوشیدنی" },
                { id: "snack", label: "خوراکی" },
                { id: "other", label: "سایر" },
              ].map((c) => (
                <button
                  key={c.id}
                  onClick={() => setFilter(c.id as typeof filter)}
                  className={`btn ${filter === c.id ? "bg-brand text-white" : "btn-secondary"} text-xs whitespace-nowrap`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 max-h-96 overflow-y-auto">
              {filtered.map((m) => (
                <button
                  key={m.id}
                  onClick={() => add(m)}
                  disabled={pending || (m.stock != null && m.stock <= 0)}
                  className="card p-3 text-right hover:border-brand transition-colors disabled:opacity-50"
                >
                  <div className="font-medium text-sm">{m.name}</div>
                  <div className="flex items-center justify-between mt-1.5">
                    <span className="text-brand text-sm font-semibold">
                      {formatToman(m.price, { unit: false })}
                    </span>
                    {m.stock != null && (
                      <span className="text-xs text-fg-muted">موجودی: {m.stock}</span>
                    )}
                  </div>
                </button>
              ))}
            </div>

            <button onClick={() => setOpen(false)} className="btn-secondary w-full">
              بستن
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
