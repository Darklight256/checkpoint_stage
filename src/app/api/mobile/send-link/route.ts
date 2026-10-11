import { NextResponse } from "next/server";
import { resolveMobileUser } from "@/lib/mobile-auth";
import { sendPaymentLinkSms } from "@/lib/kavenegar";
import { readJsonCapped } from "@/lib/http";

export const dynamic = "force-dynamic";

// SMS a generated online-payment link to the customer (Kavenegar).
export async function POST(req: Request) {
  const user = await resolveMobileUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const parsed = await readJsonCapped<{ invoiceId?: string; link?: string; amount?: number; phone?: string }>(req, 16 * 1024);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  const b = parsed.data ?? {};
  if (!b.invoiceId || !b.link) return NextResponse.json({ ok: false, error: "missing_fields" }, { status: 400 });
  if (!b.phone) return NextResponse.json({ ok: false, error: "no_phone" }, { status: 400 });

  const r = await sendPaymentLinkSms({ invoiceId: b.invoiceId, link: b.link, amount: Number(b.amount) || 0, phone: String(b.phone).trim() });
  return NextResponse.json({ ok: r.ok, error: r.ok ? undefined : r.error, status: r.status });
}
