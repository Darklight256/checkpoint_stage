import { requireCustomerPage } from "@/lib/customer-auth";
import { dateKey } from "@/lib/reservation-time";
import { ProfileForm } from "@/components/account/ProfileForm";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const c = await requireCustomerPage("/account/profile");

  return (
    <div className="card p-5 sm:p-6">
      <h2 className="font-semibold mb-4">مشخصات من</h2>
      <ProfileForm
        mode="edit"
        phone={c.phone ?? ""}
        defaults={{
          fullName: c.fullName,
          // Stored at local noon, so the server-local calendar day is the birth date.
          birthDate: c.birthDate ? dateKey(c.birthDate) : "",
          gender: c.gender ?? "",
          email: c.email ?? "",
        }}
      />
    </div>
  );
}
