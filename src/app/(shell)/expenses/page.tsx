import { prisma } from "@/lib/prisma";
import { requireManager } from "@/lib/auth";
import { ExpenseManager } from "@/components/ExpenseManager";

export const dynamic = "force-dynamic";

export default async function ExpensesPage() {
  await requireManager();
  const expenses = await prisma.expense.findMany({
    orderBy: { paidAt: "desc" },
    take: 100,
    include: { createdBy: { select: { fullName: true } } },
  });

  // Stats
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthExpenses = await prisma.expense.aggregate({
    where: { paidAt: { gte: monthStart } },
    _sum: { amount: true },
  });
  const allTimeTotal = await prisma.expense.aggregate({ _sum: { amount: true } });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">هزینه‌های مجموعه</h1>
      <ExpenseManager v2={process.env.CHECKPOINT_V2==="1"}
        expenses={expenses}
        monthTotal={monthExpenses._sum.amount ?? 0}
        allTimeTotal={allTimeTotal._sum.amount ?? 0}
      />
    </div>
  );
}
