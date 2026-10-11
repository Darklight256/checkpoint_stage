import { prisma } from "@/lib/prisma";
import { formatToman, toPersianDigits } from "@/lib/format";
import { Pagination } from "@/components/Pagination";
import { CustomerCreateButton } from "@/components/CustomerCreateButton";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 15;

export default async function WorkerCustomers(props: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const sp = await props.searchParams;
  const q = (sp.q ?? "").trim();
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);

  const where = q
    ? { OR: [{ fullName: { contains: q } }, { phone: { contains: q } }] }
    : {};

  const [total, customers] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      orderBy: [{ totalSessions: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">مشتریان</h1>
        <CustomerCreateButton />
      </div>

      <form className="flex gap-2" action="/worker/customers">
        <input
          type="text"
          name="q"
          className="input flex-1"
          placeholder="جستجو با نام یا موبایل..."
          defaultValue={q}
        />
        <button className="btn-primary px-5">جستجو</button>
      </form>

      <div className="text-xs text-fg-muted">{toPersianDigits(total)} مشتری</div>

      <div className="space-y-2">
        {customers.length === 0 ? (
          <div className="card p-8 text-center text-fg-muted">مشتری‌ای یافت نشد</div>
        ) : (
          customers.map((c) => {
            const tags: string[] = (() => {
              try { return JSON.parse(c.tags) as string[]; } catch { return []; }
            })();
            return (
              <div key={c.id} className="card p-3 flex items-center gap-3">
                <div className="h-11 w-11 rounded-full bg-brand/15 text-brand flex items-center justify-center font-bold shrink-0">
                  {c.fullName.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{c.fullName}</div>
                  <div className="text-xs text-fg-muted dir-ltr text-right">{c.phone ?? "—"}</div>
                  {tags.length > 0 && (
                    <div className="flex gap-1 mt-1 flex-wrap">
                      {tags.map((t) => (
                        <span key={t} className="badge-info text-[10px]">{t}</span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="text-left shrink-0">
                  <div className="text-xs text-fg-muted">{toPersianDigits(c.totalSessions)} سشن</div>
                  {c.walletBalance > 0 && (
                    <div className="text-xs text-success font-medium">
                      کیف: {formatToman(c.walletBalance, { unit: false })}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <Pagination basePath="/worker/customers" page={page} pages={pages} query={{ q }} />
    </div>
  );
}
