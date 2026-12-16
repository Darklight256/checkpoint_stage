import { Sidebar } from "@/components/Sidebar";
import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { countTodayReservations } from "@/lib/reservations";
import { redirect } from "next/navigation";

export default async function ShellLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // Workers use the simplified mobile panel, not the back-office shell.
  if (user.role === "worker") redirect("/worker");
  const settings = await getSettings();

  // Initial sidebar badge; Sidebar refetches it on navigation (reservationBadgeCount).
  const reservationCount = await countTodayReservations(settings);

  return (
    <div className="flex min-h-screen lg:flex-row flex-col">
      <Sidebar v2={process.env.CHECKPOINT_V2==="1"} user={user} shopName={settings.shopName} reservationCount={reservationCount} />
      <main className="flex-1 min-w-0 lg:max-w-[calc(100%-18rem)]">
        <div className="p-4 lg:p-8 max-w-7xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
