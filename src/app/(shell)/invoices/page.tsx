import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { formatToman } from "@/lib/format";
import { toJalaliDateTime } from "@/lib/jalali";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  unpaid: "پرداخت‌نشده",
  partial: "جزئی",
  paid: "پرداخت‌شده",
  refunded: "بازگشت",
};
const STATUS_BADGE: Record<string, string> = {
  unpaid: "badge-danger",
  partial: "badge-warning",
  paid: "badge-success",
  refunded: "badge-muted",
};

export default async function InvoicesPage(props: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const params = await props.searchParams;
  const where: Record<string, unknown> = {};
  if (params.status) where.status = params.status;
  if (params.q) {
    where.OR = [
      { code: { contains: params.q } },
      { customerName: { contains: params.q } },
      { customerPhone: { contains: params.q } },
    ];
  }

  const invoices = await prisma.invoice.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { session: { select: { device: { select: { label: true } } } } },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">فاکتورها</h1>

      <form className="card p-4 flex flex-wrap gap-2 items-end" action="/invoices">
        <div className="flex-1 min-w-[200px]">
          <label className="label">جستجو</label>
          <input
            type="text"
            name="q"
            className="input"
            placeholder="شماره فاکتور، نام، تلفن..."
            defaultValue={params.q ?? ""}
          />
        </div>
        <div>
          <label className="label">وضعیت</label>
          <select name="status" className="select" defaultValue={params.status ?? ""}>
            <option value="">همه</option>
            <option value="unpaid">پرداخت‌نشده</option>
            <option value="partial">جزئی</option>
            <option value="paid">پرداخت‌شده</option>
          </select>
        </div>
        <button className="btn-primary">جستجو</button>
        <Link href="/invoices" className="btn-ghost">پاک</Link>
      </form>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-bg-subtle text-fg-muted">
              <tr>
                <th className="text-right p-3 font-medium">شماره</th>
                <th className="text-right p-3 font-medium">دستگاه</th>
                <th className="text-right p-3 font-medium">مشتری</th>
                <th className="text-right p-3 font-medium">مبلغ</th>
                <th className="text-right p-3 font-medium">پرداخت‌شده</th>
                <th className="text-right p-3 font-medium">وضعیت</th>
                <th className="text-right p-3 font-medium">تاریخ</th>
              </tr>
            </thead>
            <tbody>
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center p-10 text-fg-muted">
                    فاکتوری یافت نشد
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr
                    key={inv.id}
                    className="border-t border-border hover:bg-bg-subtle/50 cursor-pointer"
                  >
                    <td className="p-3 font-mono text-xs">
                      <Link href={`/invoices/${inv.id}`} className="text-brand hover:underline">
                        {inv.code}
                      </Link>
                    </td>
                    <td className="p-3">{inv.session.device.label}</td>
                    <td className="p-3">{inv.customerName ?? "—"}</td>
                    <td className="p-3 tabular-nums font-medium">
                      {formatToman(inv.totalAmount, { unit: false })}
                    </td>
                    <td className="p-3 tabular-nums text-success">
                      {formatToman(inv.paidAmount, { unit: false })}
                    </td>
                    <td className="p-3">
                      <span className={STATUS_BADGE[inv.status] ?? "badge-muted"}>
                        {STATUS_LABELS[inv.status] ?? inv.status}
                      </span>
                    </td>
                    <td className="p-3 text-fg-muted text-xs">
                      {toJalaliDateTime(inv.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
