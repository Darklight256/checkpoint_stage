import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { formatToman, toPersianDigits } from "@/lib/format";
import { CustomerCreateButton } from "@/components/CustomerCreateButton";
import { Pagination } from "@/components/Pagination";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

export default async function CustomersPage(props: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const params = await props.searchParams;
  const q = (params.q ?? "").trim();
  const page = Math.max(1, parseInt(params.page ?? "1", 10) || 1);
  const where: Record<string, unknown> = {};
  if (q) {
    where.OR = [{ fullName: { contains: q } }, { phone: { contains: q } }];
  }
  const [total, customers] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: [{ totalSessions: "desc" }, { createdAt: "desc" }],
      include: { _count: { select: { sessionPlayers: { where: { session: { status: "ended" } } } } } },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">مشتریان</h1>
        <CustomerCreateButton />
      </div>

      <form className="card p-4 flex gap-2" action="/customers">
        <input
          type="text"
          name="q"
          className="input flex-1"
          placeholder="جستجو با نام یا شماره موبایل..."
          defaultValue={q}
        />
        <button className="btn-primary">جستجو</button>
        {q && (
          <Link href="/customers" className="btn-ghost">پاک</Link>
        )}
      </form>

      <div className="text-xs text-fg-muted">{toPersianDigits(total)} مشتری</div>

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-bg-subtle text-fg-muted">
              <tr>
                <th className="text-right p-3 font-medium">نام</th>
                <th className="text-right p-3 font-medium">موبایل</th>
                <th className="text-right p-3 font-medium">برچسب‌ها</th>
                <th className="text-right p-3 font-medium">بازی‌های پایان‌یافته</th>
                <th className="text-right p-3 font-medium">خرید ثبت‌شده</th>
                <th className="text-right p-3 font-medium">کیف پول</th>
              </tr>
            </thead>
            <tbody>
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center p-10 text-fg-muted">
                    مشتری‌ای یافت نشد
                  </td>
                </tr>
              ) : (
                customers.map((c) => {
                  const tags: string[] = (() => {
                    try { return JSON.parse(c.tags) as string[]; } catch { return []; }
                  })();
                  return (
                    <tr
                      key={c.id}
                      className="border-t border-border hover:bg-bg-subtle/50"
                    >
                      <td className="p-3">
                        <Link href={`/customers/${c.id}`} className="font-medium text-brand hover:underline">
                          {c.fullName}
                        </Link>
                      </td>
                      <td className="p-3 text-fg-muted dir-ltr text-right">
                        {c.phone ?? "—"}
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1">
                          {tags.map((t) => (
                            <span key={t} className="badge-info">{t}</span>
                          ))}
                        </div>
                      </td>
                      <td className="p-3 tabular-nums">{toPersianDigits(c._count.sessionPlayers)}</td>
                      <td className="p-3 tabular-nums">
                        {!c.totalSpent && c._count.sessionPlayers > c.totalSessions ? "سهم نامشخص" : formatToman(c.totalSpent, { unit: false })}
                      </td>
                      <td className="p-3 tabular-nums">
                        <span className={c.walletBalance > 0 ? "text-success font-medium" : "text-fg-muted"}>
                          {formatToman(c.walletBalance, { unit: false })}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Pagination basePath="/customers" page={page} pages={pages} query={{ q }} />
    </div>
  );
}
