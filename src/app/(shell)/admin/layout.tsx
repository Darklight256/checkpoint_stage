import { getCurrentUser } from "@/lib/auth";
import { redirect } from "next/navigation";

// Manager-only area. Operators are sent to the panel, workers to their panel.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "worker") redirect("/worker");
  if (user.role !== "manager") redirect("/panel");
  return <>{children}</>;
}
