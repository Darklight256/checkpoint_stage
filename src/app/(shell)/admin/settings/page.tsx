import { getSettings } from "@/lib/settings";
import { mockGatewayAllowed } from "@/lib/reservation-gateway";
import { SettingsForm } from "@/components/admin/SettingsForm";

export const dynamic = "force-dynamic";

export default async function SettingsAdmin() {
  const settings = await getSettings();
  return (
    <div className="space-y-6 max-w-2xl">
      <h1 className="text-2xl font-bold">تنظیمات سیستم</h1>
      <SettingsForm settings={settings} mockGatewayAllowed={mockGatewayAllowed()} />
    </div>
  );
}
