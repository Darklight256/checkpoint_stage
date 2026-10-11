"use client";

import { useState, useTransition } from "react";
import { Modal } from "./Modal";
import { startSession } from "@/actions/sessions";
import { searchCustomers, createCustomer } from "@/actions/customers";
import { useRouter } from "next/navigation";
import { formatToman } from "@/lib/format";

type Customer = { id: string; fullName: string; phone: string | null };

interface Props {
  device: { id: string; name: string; label: string };
  tariffs: { id: string; name: string; isDefault: boolean; hourlyRate: number }[];
  recentCustomers: Customer[];
  onClose: () => void;
  // Base path for the created session page. "/sessions" (shell) or "/worker/sessions".
  sessionBasePath?: string;
}

export function StartSessionModal({
  device,
  tariffs,
  recentCustomers,
  onClose,
  sessionBasePath = "/sessions",
}: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [tariffId, setTariffId] = useState(
    tariffs.find((t) => t.isDefault)?.id ?? tariffs[0]?.id ?? "",
  );
  const [numberOfPlayers, setNumberOfPlayers] = useState(1);
  const [selectedCustomers, setSelectedCustomers] = useState<Customer[]>([]);
  const [walkInName, setWalkInName] = useState("");
  const [walkInNames, setWalkInNames] = useState<string[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<Customer[]>([]);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function doSearch(q: string) {
    setSearchQ(q);
    if (q.length < 1) {
      setSearchResults([]);
      return;
    }
    const r = await searchCustomers(q);
    setSearchResults(r as Customer[]);
  }

  function pickCustomer(c: Customer) {
    if (selectedCustomers.find((x) => x.id === c.id)) return;
    setSelectedCustomers([...selectedCustomers, c]);
    setSearchQ("");
    setSearchResults([]);
  }

  function removeCustomer(id: string) {
    setSelectedCustomers(selectedCustomers.filter((c) => c.id !== id));
  }

  async function handleNewCustomer() {
    if (!newName.trim()) return;
    const c = await createCustomer({ fullName: newName.trim(), phone: newPhone.trim() || undefined });
    pickCustomer({ id: c.id, fullName: c.fullName, phone: c.phone });
    setNewName("");
    setNewPhone("");
    setShowNewCustomer(false);
  }

  function addWalkIn() {
    if (!walkInName.trim()) return;
    setWalkInNames([...walkInNames, walkInName.trim()]);
    setWalkInName("");
  }

  function submit() {
    setError(null);
    start(async () => {
      try {
        const result = await startSession({
          deviceId: device.id,
          tariffId,
          numberOfPlayers,
          customerIds: selectedCustomers.map((c) => c.id),
          walkInNames,
          notes: notes || undefined,
        });
        onClose();
        router.push(`${sessionBasePath}/${result.id}`);
        router.refresh();
      } catch (e) {
        const msg = e instanceof Error ? e.message : "خطا در شروع سشن";
        setError(translateError(msg));
      }
    });
  }

  const tariff = tariffs.find((t) => t.id === tariffId);
  const totalPlayers = Math.max(numberOfPlayers, selectedCustomers.length + walkInNames.length, 1);

  return (
    <Modal open onClose={onClose} title={`شروع سشن — ${device.name}`} size="lg">
      <div className="space-y-4">
        {/* Tariff */}
        <div>
          <label className="label">تعرفه</label>
          <select
            className="select"
            value={tariffId}
            onChange={(e) => setTariffId(e.target.value)}
          >
            {tariffs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} — {formatToman(t.hourlyRate)} / ساعت
              </option>
            ))}
          </select>
        </div>

        {/* Players */}
        <div>
          <label className="label">تعداد بازیکن</label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-secondary h-10 w-10 p-0"
              onClick={() => setNumberOfPlayers(Math.max(1, numberOfPlayers - 1))}
            >
              −
            </button>
            <input
              type="number"
              className="input text-center w-20"
              value={totalPlayers}
              min={1}
              onChange={(e) => setNumberOfPlayers(Math.max(1, +e.target.value || 1))}
            />
            <button
              type="button"
              className="btn-secondary h-10 w-10 p-0"
              onClick={() => setNumberOfPlayers(numberOfPlayers + 1)}
            >
              +
            </button>
            <span className="text-xs text-fg-muted mr-2">نفر</span>
          </div>
        </div>

        {/* Customers */}
        <div>
          <label className="label">مشتریان (اختیاری)</label>

          {selectedCustomers.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {selectedCustomers.map((c) => (
                <span key={c.id} className="badge-info">
                  {c.fullName}
                  <button
                    onClick={() => removeCustomer(c.id)}
                    className="hover:text-danger"
                  >
                    ✕
                  </button>
                </span>
              ))}
              {walkInNames.map((n, i) => (
                <span key={i} className="badge-muted">
                  {n}
                  <button
                    onClick={() => setWalkInNames(walkInNames.filter((_, idx) => idx !== i))}
                    className="hover:text-danger"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}

          <input
            className="input"
            placeholder="جستجو با نام یا شماره موبایل..."
            value={searchQ}
            onChange={(e) => doSearch(e.target.value)}
          />

          {searchResults.length > 0 && (
            <div className="mt-1 border border-border rounded-xl divide-y divide-border max-h-44 overflow-y-auto">
              {searchResults.map((c) => (
                <button
                  key={c.id}
                  onClick={() => pickCustomer(c)}
                  className="w-full text-right px-3 py-2 hover:bg-bg-subtle text-sm"
                >
                  <div>{c.fullName}</div>
                  {c.phone && <div className="text-xs text-fg-muted">{c.phone}</div>}
                </button>
              ))}
            </div>
          )}

          {!searchQ && recentCustomers.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="text-xs text-fg-subtle py-1">اخیر:</span>
              {recentCustomers.slice(0, 5).map((c) => (
                <button
                  key={c.id}
                  onClick={() => pickCustomer(c)}
                  className="badge-muted hover:bg-brand/15 hover:text-brand"
                  type="button"
                >
                  {c.fullName}
                </button>
              ))}
            </div>
          )}

          <div className="mt-2 flex gap-2">
            <input
              className="input flex-1"
              placeholder="یا نام موقت بازیکن..."
              value={walkInName}
              onChange={(e) => setWalkInName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addWalkIn();
                }
              }}
            />
            <button
              type="button"
              className="btn-secondary"
              onClick={addWalkIn}
              disabled={!walkInName.trim()}
            >
              افزودن
            </button>
          </div>

          <button
            type="button"
            className="text-xs text-brand mt-2 hover:underline"
            onClick={() => setShowNewCustomer((v) => !v)}
          >
            {showNewCustomer ? "بستن فرم مشتری جدید" : "+ مشتری جدید"}
          </button>

          {showNewCustomer && (
            <div className="mt-2 space-y-2 p-3 bg-bg-subtle rounded-xl">
              <input
                className="input"
                placeholder="نام و نام خانوادگی"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <input
                className="input"
                placeholder="شماره موبایل (اختیاری)"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />
              <button
                className="btn-success w-full"
                type="button"
                onClick={handleNewCustomer}
                disabled={!newName.trim()}
              >
                ثبت و افزودن
              </button>
            </div>
          )}
        </div>

        {/* Notes */}
        <div>
          <label className="label">یادداشت (اختیاری)</label>
          <textarea
            className="textarea"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثلاً: مهمان خاص، تخفیف وعده داده، ..."
          />
        </div>

        {tariff && (
          <div className="bg-brand/10 rounded-xl px-4 py-3 text-sm">
            <div className="flex justify-between">
              <span>نرخ ساعتی:</span>
              <span className="font-medium">{formatToman(tariff.hourlyRate)}</span>
            </div>
          </div>
        )}

        {error && (
          <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">
            {error}
          </div>
        )}

        <div className="flex gap-2 pt-2">
          <button
            className="btn-secondary flex-1"
            onClick={onClose}
            disabled={pending}
          >
            انصراف
          </button>
          <button
            className="btn-primary flex-[2]"
            onClick={submit}
            disabled={pending || !tariffId}
          >
            {pending ? "در حال شروع..." : "شروع سشن"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function translateError(msg: string): string {
  const map: Record<string, string> = {
    DEVICE_NOT_AVAILABLE: "دستگاه آزاد نیست",
    DEVICE_NOT_FOUND: "دستگاه یافت نشد",
    DEVICE_INACTIVE: "دستگاه غیرفعال است",
    NO_DEFAULT_TARIFF: "تعرفه‌ای تعریف نشده",
    UNAUTHORIZED: "ابتدا وارد شوید",
  };
  return map[msg] ?? msg;
}
