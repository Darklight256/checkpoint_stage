import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMobileUser } from "@/lib/mobile-auth";

export const dynamic = "force-dynamic";

// Recent invoices for the worker app's "فاکتورها" screen, with paid/unpaid status.
export async function GET(req: Request) {
  const user = await resolveMobileUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? "";
  const q = (url.searchParams.get("q") ?? "").trim();

  const where: Record<string, unknown> = {};
  if (status === "unpaid") where.status = { in: ["unpaid", "partial"] };
  else if (status === "paid") where.status = "paid";
  if (q) where.OR = [{ code: { contains: q } }, { customerName: { contains: q } }, { customerPhone: { contains: q } }];

  const invoices = await prisma.invoice.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 60,
    select: {
      id: true, code: true, totalAmount: true, depositApplied: true, paidAmount: true, status: true, createdAt: true,
      customerName: true,
      session: { select: { id: true, clientRef: true, device: { select: { name: true, label: true, color: true } } } },
    },
  });

  return NextResponse.json({ ok: true, invoices });
}
