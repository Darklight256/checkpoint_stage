"use client";

import { useState, useTransition } from "react";
import { Modal } from "./Modal";
import { sendInvoice } from "@/actions/sms";

interface Props {
  invoiceId: string;
  defaultPhone: string | null;
  defaultMessage: string;
}

export function SendInvoiceSmsButton({ invoiceId, defaultPhone, defaultMessage }: Props) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState(defaultPhone ?? "");
  const [message, setMessage] = useState(defaultMessage);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; msg: string } | null>(null);

  function submit() {
    setResult(null);
    if (!phone.trim()) {
      setResult({ ok: false, msg: "شماره موبایل را وارد کنید" });
      return;
    }
    start(async () => {
      const r = await sendInvoice(invoiceId, message);
      setResult(
        r.ok
          ? { ok: true, msg: "✓ پیامک با موفقیت ارسال شد" }
          : {
              ok: false,
              msg: r.error === "MISSING_API_KEY"
                ? "ابتدا کاوه‌نگار را از تنظیمات پیکربندی کنید"
                : r.error === "NO_PHONE"
                ? "شماره موبایل ثبت نشده"
                : (r.error ?? `خطا (${r.status})`),
            },
      );
      if (r.ok) {
        setTimeout(() => { setOpen(false); setResult(null); }, 1500);
      }
    });
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn-secondary text-sm">
        📱 SMS
      </button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title="ارسال پیامک فاکتور" size="md">
          <div className="space-y-3">
            <div>
              <label className="label">شماره موبایل گیرنده</label>
              <input
                className="input dir-ltr text-left"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="09..."
              />
            </div>
            <div>
              <label className="label">متن پیام</label>
              <textarea
                className="textarea"
                rows={6}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <div className="text-xs text-fg-muted mt-1 flex justify-between">
                <span>{message.length} کاراکتر</span>
                <span>~{Math.ceil(message.length / 70)} پیام</span>
              </div>
            </div>

            {result && (
              <div className={`rounded-xl px-3 py-2 text-sm ${
                result.ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger"
              }`}>
                {result.msg}
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button onClick={() => setOpen(false)} className="btn-secondary flex-1">
                انصراف
              </button>
              <button
                onClick={submit}
                disabled={pending || !phone.trim()}
                className="btn-primary flex-[2]"
              >
                {pending ? "در حال ارسال..." : "ارسال پیامک"}
              </button>
            </div>

            <div className="text-xs text-fg-subtle text-center">
              ارسال از طریق سرویس کاوه‌نگار
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
