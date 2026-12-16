import { getCurrentCustomer } from "@/lib/customer-auth";
import { customerLogout } from "@/actions/customer-auth";
import { toPersianDigits } from "@/lib/format";
import { AccountNav } from "@/components/account/AccountNav";

export const dynamic = "force-dynamic";

// Chrome only. Every account page guards itself with its exact path
// (requireCustomerPage), so a logged-out visitor comes back to that page after login.
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const customer = await getCurrentCustomer();
  if (!customer) return <>{children}</>;
  const firstName = customer.fullName.trim().split(/\s+/)[0];

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 sm:py-8">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold truncate">سلام{firstName ? `، ${firstName}` : ""} 👋</h1>
          {customer.phone && (
            <div className="text-sm text-fg-muted dir-ltr text-right tabular-nums">{toPersianDigits(customer.phone)}</div>
          )}
        </div>
        <form action={customerLogout}>
          <button type="submit" className="btn-ghost text-sm px-3 hover:text-danger">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            خروج
          </button>
        </form>
      </div>
      <AccountNav v2={process.env.CHECKPOINT_V2==="1"} />
      <div className="mt-5">{children}</div>
    </div>
  );
}
