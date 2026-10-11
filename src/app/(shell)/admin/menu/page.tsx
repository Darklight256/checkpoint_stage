import { prisma } from "@/lib/prisma";
import { MenuManager } from "@/components/admin/MenuManager";

export const dynamic = "force-dynamic";

export default async function MenuAdmin() {
  const items = await prisma.menuItem.findMany({ orderBy: { sortOrder: "asc" } });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">منوی بوفه</h1>
      <MenuManager items={items} />
    </div>
  );
}
