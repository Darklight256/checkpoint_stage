import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveMobileUser } from "@/lib/mobile-auth";
import { readJsonCapped } from "@/lib/http";

export const dynamic = "force-dynamic";

// Create (or find by phone) a customer from the worker app's "add customer" flow.
export async function POST(req: Request) {
  const user = await resolveMobileUser(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const parsed = await readJsonCapped<{ fullName?: string; phone?: string }>(req, 8 * 1024);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  const fullName = String(parsed.data?.fullName ?? "").trim();
  const phone = parsed.data?.phone ? String(parsed.data.phone).trim() : null;
  if (!fullName) return NextResponse.json({ ok: false, error: "name_required" }, { status: 400 });

  // Reuse an existing record if the phone already belongs to someone.
  let customer = phone ? await prisma.customer.findUnique({ where: { phone } }) : null;
  if (!customer) {
    try {
      customer = await prisma.customer.create({ data: { fullName, phone: phone || null, tags: "[]" } });
    } catch {
      // phone unique race
      customer = phone ? await prisma.customer.findUnique({ where: { phone } }) : null;
      if (!customer) return NextResponse.json({ ok: false, error: "create_failed" }, { status: 400 });
    }
  }

  return NextResponse.json({
    ok: true,
    customer: { id: customer.id, fullName: customer.fullName, phone: customer.phone, walletBalance: process.env.CHECKPOINT_V2 === "1" && user.role !== "manager" ? null : customer.walletBalance },
  });
}
