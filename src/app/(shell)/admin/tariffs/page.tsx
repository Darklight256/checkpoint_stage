import { prisma } from "@/lib/prisma";
import { TariffManager } from "@/components/admin/TariffManager";

export const dynamic = "force-dynamic";

export default async function TariffsAdmin() {
  const tariffs = await prisma.tariff.findMany({
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">تعرفه‌ها</h1>
        <p className="text-fg-muted text-sm mt-1">
          تعرفه‌ها قواعد محاسبه هزینه را تعیین می‌کنند. می‌توانید نرخ ساعتی، حداقل
          هزینه، گرد کردن، اضافه‌بهای ساعات شلوغ و موارد دیگر را شخصی‌سازی کنید.
        </p>
      </div>
      <TariffManager
        tariffs={tariffs.map((t) => ({
          ...t,
          timeRules: parseJson(t.timeRules, []),
          categoryRates: parseJson(t.categoryRates, {}),
          perPersonRates: parseJson<number[]>(t.perPersonRates, []),
        }))}
      />
    </div>
  );
}

function parseJson<T>(s: string, fallback: T): T {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
