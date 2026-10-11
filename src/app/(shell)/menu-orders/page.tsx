import { prisma } from "@/lib/prisma";
import { formatToman } from "@/lib/format";
import { toJalaliDateTime } from "@/lib/jalali";
import { startOfDay } from "@/lib/jalali";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function MenuOrdersPage() {
  const todayStart = startOfDay();

  const [orders, todayAgg, topItems] = await Promise.all([
    prisma.menuOrder.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        menuItem: { select: { name: true, category: true } },
        session: {
          select: {
            id: true,
            device: { select: { label: true, name: true } },
            invoice: { select: { id: true, code: true } },
          },
        },
      },
    }),
    prisma.menuOrder.aggregate({
      where: { createdAt: { gte: todayStart } },
      _sum: { totalPrice: true },
      _count: { id: true },
    }),
    prisma.menuOrder.groupBy({
      by: ["menuItemId"],
      _sum: { quantity: true, totalPrice: true },
      orderBy: { _sum: { quantity: "desc" } },
      take: 10,
    }),
  ]);

  const itemNames = new Map(
    (await prisma.menuItem.findMany({
      where: { id: { in: topItems.map((t) => t.menuItemId) } },
    })).map((m) => [m.id, m.name]),
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">سفارش‌های بوفه</h1>

      <div className="grid grid-cols-2 gap-3">
        <Stat label="تعداد سفارش امروز" value={String(todayAgg._count.id)} />
        <Stat label="فروش بوفه امروز" value={formatToman(todayAgg._sum.totalPrice ?? 0)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card overflow-hidden">
          <div className="p-4 border-b border-border">
            <h3 className="font-semibold">آخرین سفارش‌ها</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-bg-subtle text-fg-muted">
                <tr>
                  <th className="text-right p-3 font-medium">آیتم</th>
                  <th className="text-right p-3 font-medium">دستگاه</th>
                  <th className="text-right p-3 font-medium">تعداد</th>
                  <th className="text-right p-3 font-medium">مبلغ</th>
                  <th className="text-right p-3 font-medium">زمان</th>
                </tr>
              </thead>
              <tbody>
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center p-10 text-fg-muted">
                      سفارشی ثبت نشده
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => (
                    <tr key={o.id} className="border-t border-border">
                      <td className="p-3 font-medium">{o.menuItem.name}</td>
                      <td className="p-3">
                        {o.session.invoice ? (
                          <Link
                            href={`/invoices/${o.session.invoice.id}`}
                            className="text-brand hover:underline"
                          >
                            {o.session.device.label}
                          </Link>
                        ) : (
                          <Link
                            href={`/sessions/${o.session.id}`}
                            className="text-brand hover:underline"
                          >
                            {o.session.device.label}
                          </Link>
                        )}
                      </td>
                      <td className="p-3 tabular-nums">{o.quantity}</td>
                      <td className="p-3 tabular-nums font-medium">
                        {formatToman(o.totalPrice, { unit: false })}
                      </td>
                      <td className="p-3 text-fg-muted text-xs">
                        {toJalaliDateTime(o.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="font-semibold mb-3">پرفروش‌ترین آیتم‌ها</h3>
          <div className="space-y-2">
            {topItems.length === 0 ? (
              <div className="text-sm text-fg-muted text-center py-4">آماری وجود ندارد</div>
            ) : (
              topItems.map((t, i) => (
                <div key={t.menuItemId} className="flex items-center gap-3">
                  <div className="w-6 text-sm font-bold text-fg-muted">#{i + 1}</div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm">
                      {itemNames.get(t.menuItemId) ?? "—"}
                    </div>
                    <div className="text-xs text-fg-muted">{t._sum.quantity} عدد</div>
                  </div>
                  <div className="text-sm font-bold tabular-nums">
                    {formatToman(t._sum.totalPrice ?? 0, { unit: false })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-fg-muted">{label}</div>
      <div className="text-2xl font-bold mt-1">{value}</div>
    </div>
  );
}
