"use client";

import {Checkout} from "./v2/Checkout"
import { useEffect, useState, useTransition } from "react";
import { recordPayment, generatePaymentLink, chargeCardTerminal } from "@/actions/payments";
import { sendPaymentLink } from "@/actions/sms";
import { useRouter } from "next/navigation";
import { formatToman } from "@/lib/format";
import { BankCardsList, type BankCardItem } from "./BankCardsList";

type Customer = { id: string; fullName: string; phone: string | null; walletBalance: number };
type Method = "cash" | "transfer" | "card" | "online" | "wallet";

interface Props {
  v2?: boolean;
  invoiceId: string;
  remaining: number;
  players: Customer[];
  cards?: BankCardItem[];
  posEnabled?: boolean;
}

const METHODS = [
  { id: "cash", label: "نقدی", icon: "💵" },
  { id: "transfer", label: "کارت‌به‌کارت", icon: "🏦" },
  { id: "card", label: "کارتخوان", icon: "💳" },
  { id: "online", label: "آنلاین", icon: "🌐" },
  { id: "wallet", label: "کیف پول", icon: "👛" },
] as const;

export function PaymentForm({ v2, invoiceId, remaining, players, cards = [], posEnabled = false }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [method, setMethod] = useState<Method>("cash");
  const [amount, setAmount] = useState(remaining);
  useEffect(() => setAmount(remaining), [remaining]);
  const [customerId, setCustomerId] = useState<string>("");
  const [reference, setReference] = useState("");
  const [proofImage, setProofImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paymentLink, setPaymentLink] = useState<string | null>(null);

  // The "کارتخوان" method drives the physical terminal only when PC-POS is configured.
  const usePosTerminal = posEnabled && method === "card";

  function submit() {
    setError(null);
    setPaymentLink(null);
    start(async () => {
      try {
        if (method === "online") {
          const r = await generatePaymentLink({ invoiceId, amount, customerId: customerId || undefined });
          setPaymentLink(r.url);
          router.refresh();
          return;
        }
        if (usePosTerminal) {
          const r = await chargeCardTerminal({ invoiceId, amount, customerId: customerId || undefined });
          if (!r.ok) {
            setError(r.error ?? "تراکنش کارتخوان ناموفق بود");
            return;
          }
          router.refresh();
          return;
        }
        await recordPayment({
          invoiceId,
          amount,
          method,
          customerId: customerId || undefined,
          reference: reference || undefined,
          proofImage: proofImage || undefined,
        });
        setReference("");
        setProofImage(null);
        router.refresh();
      } catch (e) {
        setError(translatePaymentError(e));
      }
    });
  }

  return (
    <div className="space-y-4">
      {v2&&<Checkout invoiceId={invoiceId}/>}
      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
        {METHODS.filter(m=>!v2||m.id!=="wallet").map((m) => (
          <button
            key={m.id}
            onClick={() => setMethod(m.id)}
            className={`btn flex-col h-auto py-3 ${method === m.id ? "bg-brand text-white" : "btn-secondary"}`}
            type="button"
          >
            <span className="text-lg">{m.icon}</span>
            <span className="text-[11px] leading-tight">{m.label}</span>
          </button>
        ))}
      </div>

      {method === "transfer" && (
        <div>
          <label className="label">واریز به یکی از کارت‌های زیر:</label>
          <BankCardsList cards={cards} />
          <p className="text-xs text-fg-subtle mt-2">
            پس از دریافت واریز، مبلغ و شماره پیگیری را ثبت کنید.
          </p>
        </div>
      )}

      <div>
        <label className="label">مبلغ</label>
        <div className="grid grid-cols-3 gap-2 mb-2">
          <button type="button" onClick={() => setAmount(remaining)} className="btn-secondary text-sm">
            کل ({formatToman(remaining, { unit: false })})
          </button>
          <button type="button" onClick={() => setAmount(Math.round(remaining / 2))} className="btn-secondary text-sm">
            نیمی
          </button>
          <button type="button" onClick={() => setAmount(0)} className="btn-secondary text-sm">
            پاک‌کردن
          </button>
        </div>
        <input
          type="number"
          className="input"
          value={amount || ""}
          onChange={(e) => setAmount(Math.max(0, +e.target.value || 0))}
        />
      </div>

      {(method === "wallet" || players.length > 0) && (
        <div>
          <label className="label">
            مشتری {method === "wallet" && <span className="text-danger">*</span>}
          </label>
          <select
            className="select"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
          >
            <option value="">{method === "wallet" ? "انتخاب کنید..." : "بدون مشتری"}</option>
            {players.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName}
                {method === "wallet" && ` — موجودی: ${formatToman(c.walletBalance, { unit: false })}`}
              </option>
            ))}
          </select>
        </div>
      )}

      {usePosTerminal && (
        <div className="bg-info/10 text-info rounded-xl px-3 py-2 text-sm">
          💳 با زدن دکمه، مبلغ روی دستگاه کارتخوان سامان‌کیش ارسال می‌شود. از مشتری بخواهید کارت بکشد و منتظر تأیید بمانید.
        </div>
      )}

      {((method === "card" && !usePosTerminal) || method === "online" || method === "transfer") && (
        <div>
          <label className="label">شماره پیگیری / مرجع</label>
          <input
            type="text"
            className="input"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder={method === "transfer" ? "مثلاً ۴ رقم آخر کارت مبدأ یا ساعت واریز" : "اختیاری"}
          />
        </div>
      )}

      {/* Receipt image — useful for any in-person method (transfer/card/cash/wallet) */}
      {method !== "online" && !usePosTerminal && (
        <ProofUpload value={proofImage} onChange={setProofImage} optional={method !== "transfer"} />
      )}

      {error && (
        <div className="bg-danger/10 text-danger rounded-xl px-3 py-2 text-sm">{error}</div>
      )}

      {paymentLink && (
        <PaymentLinkActions
          link={paymentLink}
          invoiceId={invoiceId}
          amount={amount}
          phone={players.find((p) => p.id === customerId)?.phone ?? undefined}
        />
      )}

      <button
        onClick={submit}
        disabled={pending || amount <= 0 || (method === "wallet" && !customerId)}
        className="btn-success w-full"
      >
        {pending
          ? usePosTerminal
            ? "در حال ارسال به کارتخوان..."
            : "در حال ثبت..."
          : method === "online"
            ? "ساخت لینک پرداخت"
            : usePosTerminal
              ? "ارسال به کارتخوان"
              : "ثبت پرداخت"}
      </button>
    </div>
  );
}

function PaymentLinkActions({
  link,
  invoiceId,
  amount,
  phone,
}: {
  link: string;
  invoiceId: string;
  amount: number;
  phone?: string;
}) {
  const [pending, start] = useTransition();
  const [smsPhone, setSmsPhone] = useState(phone ?? "");
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [copied, setCopied] = useState(false);

  function copy() {
    navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function sendSms() {
    setStatus(null);
    if (!smsPhone.trim()) {
      setStatus({ ok: false, msg: "شماره موبایل را وارد کنید" });
      return;
    }
    start(async () => {
      const r = await sendPaymentLink({
        invoiceId,
        link,
        amount,
        phone: smsPhone.trim(),
      });
      setStatus(
        r.ok
          ? { ok: true, msg: "✓ لینک پرداخت ارسال شد" }
          : { ok: false, msg: r.error === "MISSING_API_KEY"
              ? "ابتدا کاوه‌نگار را در تنظیمات پیکربندی کنید"
              : (r.error ?? `خطا (${r.status})`) },
      );
    });
  }

  return (
    <div className="bg-info/10 rounded-xl p-3 text-sm space-y-2">
      <div className="font-medium">لینک پرداخت ساخته شد:</div>
      <div className="font-mono text-xs break-all bg-bg-card rounded p-2 dir-ltr">
        {link}
      </div>
      <button
        type="button"
        onClick={copy}
        className="btn-secondary text-xs w-full"
      >
        {copied ? "✓ کپی شد" : "کپی لینک"}
      </button>

      <div className="flex gap-2 pt-1">
        <input
          type="text"
          className="input flex-1 dir-ltr text-left text-sm"
          placeholder="09..."
          value={smsPhone}
          onChange={(e) => setSmsPhone(e.target.value)}
        />
        <button
          type="button"
          onClick={sendSms}
          disabled={pending}
          className="btn-primary text-xs"
        >
          {pending ? "..." : "📱 ارسال SMS"}
        </button>
      </div>

      <div className="flex gap-2">
        <a
          href={`https://wa.me/${smsPhone ? "98" + smsPhone.replace(/^0/, "") : ""}?text=${encodeURIComponent("لینک پرداخت: " + link)}`}
          target="_blank"
          rel="noopener"
          className="btn-secondary text-xs flex-1"
        >
          واتساپ
        </a>
      </div>

      {status && (
        <div className={`text-xs ${status.ok ? "text-success" : "text-danger"}`}>
          {status.msg}
        </div>
      )}
    </div>
  );
}

// Downscale + re-encode a chosen image to a compact JPEG data URL so the stored
// proof stays small (the server caps proofImage length).
function compressImage(file: File, maxW = 1100, quality = 0.6): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read_failed"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("decode_failed"));
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("no_canvas"));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function ProofUpload({
  value,
  onChange,
  optional,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  optional: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <label className="label">
        تصویر رسید {optional ? <span className="text-fg-subtle text-xs">(اختیاری)</span> : <span className="text-danger">*</span>}
      </label>
      {value ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="رسید" className="h-20 rounded-lg border border-border" />
          <button type="button" onClick={() => onChange(null)} className="btn-secondary text-sm">
            حذف تصویر
          </button>
        </div>
      ) : (
        <label className="btn-secondary text-sm cursor-pointer inline-flex items-center gap-2">
          {busy ? "در حال پردازش..." : "📷 افزودن تصویر رسید"}
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setBusy(true);
              try {
                onChange(await compressImage(file));
              } catch {
                /* ignore — user can retry */
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
      )}
    </div>
  );
}

function translatePaymentError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const map: Record<string, string> = {
    INVOICE_NOT_FOUND: "فاکتور یافت نشد",
    WALLET_REQUIRES_CUSTOMER: "برای پرداخت از کیف پول، مشتری انتخاب کنید",
    CUSTOMER_NOT_FOUND: "مشتری یافت نشد",
    INSUFFICIENT_WALLET: "موجودی کیف پول کافی نیست",
    PROOF_IMAGE_TOO_LARGE: "حجم تصویر رسید زیاد است. تصویر کوچک‌تری انتخاب کنید",
  };
  return map[msg] ?? msg;
}
