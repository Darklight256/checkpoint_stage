import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { formatToman } from "@/lib/format";
import { toJalaliDateTime } from "@/lib/jalali";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  unpaid: "پرداخت‌نشده",
  partial: "نیمه‌پرداخت",
  paid: "پرداخت‌شده",
  refunded: "بازگشت",
};
const STATUS_BADGE: Record<string, string> = {
  unpaid: "badge-danger",
  partial: "badge-warning",
  paid: "badge-success",
  refunded: "badge-muted",
};

const FILTERS = [
  { key: "", label: "همه" },
  { key: "unpaid", label: "پرداخت‌نشده" },
  { key: "paid", label: "پرداخت‌شده" },
] as const;

export default async function WorkerInvoices(props: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const sp = await props.searchParams;
  const status = sp.status ?? "";
  const q = (sp.q ?? "").trim();

  const where: Record<string, unknown> = {};
  if (status === "unpaid") where.status = { in: ["unpaid", "partial"] };
  else if (status) where.status = status;
  if (q) {
    where.OR = [
      { code: { contains: q } },
      { customerName: { contains: q } },
      { customerPhone: { contains: q } },
    ];
  }

  const invoices = await prisma.invoice.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 80,
    include: { session: { select: { id: true, device: { select: { name: true, label: true, color: true } } } } },
  });

  const buildHref = (s: string) => {
    const params = new URLSearchParams();
    if (s) params.set("status", s);
    if (q) params.set("q", q);
    const qs = params.toString();
    return `/worker/invoices${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">فاکتورها</h1>

      {/* Search */}
      <form action="/worker/invoices" className="flex gap-2">
        {status && <input type="hidden" name="status" value={status} />}
        <input
          type="text"
          name="q"
          inputMode="numeric"
          className="input flex-1"
          placeholder="شماره فاکتور یا نام مشتری..."
          defaultValue={q}
        />
        <button className="btn-primary px-4">جستجو</button>
      </form>

      {/* Status filter chips */}
      <div className="grid grid-cols-3 gap-2">
        {FILTERS.map((f) => {
          const active = status === f.key;
          return (
            <Link
              key={f.key}
              href={buildHref(f.key)}
              className={`text-center py-2 rounded-xl text-sm font-medium border transition-colors ${
                active ? "bg-brand text-white border-brand" : "border-border text-fg-muted hover:text-fg"
              }`}
            >
              {f.label}
            </Link>
          );
        })}
      </div>

      {/* List */}
      {invoices.length === 0 ? (
        <div className="card p-10 text-center text-fg-muted">
          <div className="text-3xl mb-2">🧾</div>
          فاکتوری یافت نشد
        </div>
      ) : (
        <div className="space-y-2">
          {invoices.map((inv) => {
            const remaining = Math.max(0, inv.totalAmount - inv.depositApplied - inv.paidAmount);
            return (
              <Link
                key={inv.id}
                href={`/worker/sessions/${inv.session.id}`}
                className="card p-3 flex items-center gap-3 active:bg-bg-subtle/60 transition-colors"
              >
                <div
                  className="h-10 w-10 rounded-xl flex items-center justify-center font-bold text-white text-sm shrink-0"
                  style={{ background: inv.session.device.color }}
                >
                  {inv.session.device.label}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-sm">{inv.code}</span>
                    <span className="text-xs text-fg-muted truncate">{inv.session.device.name}</span>
                  </div>
                  <div className="text-xs text-fg-muted mt-0.5">{toJalaliDateTime(inv.createdAt)}</div>
                  {inv.status === "partial" && (
                    <div className="text-xs text-warning mt-0.5">
                      باقی‌مانده: {formatToman(remaining)}
                    </div>
                  )}
                </div>
                <div className="text-left shrink-0">
                  <div className="tabular-nums font-bold text-sm">
                    {formatToman(remaining, { unit: false })}
                  </div>
                  <div className="text-[10px] text-fg-muted">قابل دریافت</div>
                  <span className={`${STATUS_BADGE[inv.status] ?? "badge-muted"} mt-1 inline-block`}>
                    {STATUS_LABEL[inv.status] ?? inv.status}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
