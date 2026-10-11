import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { UserManager } from "@/components/admin/UserManager";

export const dynamic = "force-dynamic";

export default async function UsersAdmin() {
  const me = await getCurrentUser();
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, fullName: true, username: true, role: true, active: true, createdAt: true },
  });
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">کاربران سیستم</h1>
      <UserManager users={users} currentUserId={me?.id ?? ""} />
    </div>
  );
}
