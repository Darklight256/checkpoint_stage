import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { redirect } from "next/navigation";
import { WorkerNav } from "@/components/worker/WorkerNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Logo } from "@/components/Logo";

export const dynamic = "force-dynamic";

export default async function WorkerLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const settings = await getSettings();

  return (
    <div className="min-h-screen flex flex-col bg-bg">
      <header className="sticky top-0 z-30 h-14 bg-bg-card border-b border-border flex items-center justify-between px-4">
        <div className="flex items-center gap-2 min-w-0">
          <Logo size={32} />
          <div className="font-semibold truncate text-sm">{settings.shopName}</div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-fg-muted hidden sm:inline">{user.fullName}</span>
          <ThemeToggle />
        </div>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto p-4 pb-24">{children}</main>

      <WorkerNav v2={process.env.CHECKPOINT_V2==="1"} />
    </div>
  );
}
