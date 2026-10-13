import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMobileUser } from "@/lib/mobile-auth";
import { recordMobilePayment } from "@/lib/mobile-sync";
import { startOnlinePayment } from "@/lib/online-payment";
import { pcposSale } from "@/lib/pcpos";
import { getSettings } from "@/lib/settings";
import { readJsonCapped } from "@/lib/http";

export const dynamic = "force-dynamic";

// Online payment from the worker app. Mirrors the web PaymentForm methods:
//   cash | transfer | wallet  → recorded directly (offline:false)
//   pos                       → charges the Saman Kish terminal, then records a card payment
//   online                    → returns a gateway link (recorded on callback)
export async function POST(req: Request) {
  const user = await resolveMobileUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  // Up to ~2MB so a base64 receipt fits.
  const parsed = await readJsonCapped<Record<string, unknown>>(req, 2 * 1024 * 1024);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  const b = parsed.data ?? {};

  // Resolve the invoice from id / code / session clientRef.
  let invoiceId: string | undefined;
  if (typeof b.invoiceId === "string") invoiceId = b.invoiceId;
  else if (typeof b.invoiceCode === "string") {
    invoiceId = (await prisma.invoice.findFirst({ where: { code: b.invoiceCode }, select: { id: true } }))?.id;
  } else if (typeof b.sessionClientRef === "string") {
    invoiceId = (await prisma.session.findUnique({ where: { clientRef: b.sessionClientRef }, select: { invoice: { select: { id: true } } } }))?.invoice?.id;
  }
  if (!invoiceId) return NextResponse.json({ ok: false, error: "invoice_not_found" }, { status: 404 });

  const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { id: true, code: true, totalAmount: true, depositApplied: true, paidAmount: true } });
  if (!invoice) return NextResponse.json({ ok: false, error: "invoice_not_found" }, { status: 404 });

  const remaining = Math.max(0, invoice.totalAmount - invoice.depositApplied - invoice.paidAmount);
  const method = String(b.method || "cash");
  const amount = b.fullPayment ? remaining : Math.round(Number(b.amount));
  const customerId = typeof b.customerId === "string" && b.customerId ? b.customerId : undefined;

  try {
    if (method === "online") {
      if (amount <= 0) return NextResponse.json({ ok: false, error: "invalid_amount" }, { status: 400 });
      const r = await startOnlinePayment({ invoiceId, amountToman: amount, customerId, createdById: user.id });
      if (r.error || !r.url) return NextResponse.json({ ok: false, error: r.error ?? "link_failed" }, { status: 400 });
      return NextResponse.json({ ok: true, link: r.url });
    }

    if (method === "pos") {
      if (amount <= 0) return NextResponse.json({ ok: false, error: "invalid_amount" }, { status: 400 });
      const s = await getSettings();
      if (!s.pcposEnabled) return NextResponse.json({ ok: false, error: "درگاه کارتخوان فعال نیست" }, { status: 400 });
      const sale = await pcposSale({
        creds: { username: s.pcposUsername, password: s.pcposPassword, terminalId: s.pcposTerminalId },
        amountToman: amount,
        resNum: invoice.code,
      });
      if (!sale.ok) return NextResponse.json({ ok: false, error: sale.error ?? "pos_failed" }, { status: 400 });
      await recordMobilePayment(
        user.id, invoiceId,
        { amount, method: "card", reference: sale.refId, comment: "کارتخوان سامان‌کیش", clientRef: b.clientRef, customerId },
        false,
      );
      const after = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { paidAmount: true, status: true } });
      return NextResponse.json({ ok: true, refId: sale.refId, paid: after?.paidAmount ?? 0, status: after?.status ?? "unpaid" });
    }

    // cash | transfer | card | wallet
    await recordMobilePayment(
      user.id, invoiceId,
      {
        amount: b.fullPayment ? undefined : amount,
        fullPayment: b.fullPayment,
        method,
        customerId,
        reference: b.reference,
        comment: b.comment,
        proofImage: b.proofImage,
        clientRef: b.clientRef,
      },
      false,
    );
    const updated = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { paidAmount: true, status: true } });
    return NextResponse.json({ ok: true, paid: updated?.paidAmount ?? 0, status: updated?.status ?? "unpaid" });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "pay_failed" }, { status: 400 });
  }
}
