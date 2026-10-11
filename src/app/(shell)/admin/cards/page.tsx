import { prisma } from "@/lib/prisma";
import { CardManager } from "@/components/admin/CardManager";

export const dynamic = "force-dynamic";

export default async function CardsAdmin() {
  const cards = await prisma.bankCard.findMany({ orderBy: { sortOrder: "asc" } });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">کارت‌های واریز (کارت‌به‌کارت)</h1>
        <p className="text-fg-muted text-sm mt-1">
          این شماره کارت‌ها هنگام پرداخت «کارت‌به‌کارت» در پنل و صفحه‌ی پرداخت به مشتری نمایش داده می‌شوند.
        </p>
      </div>
      <CardManager cards={cards} />
    </div>
  );
}
