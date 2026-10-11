import Link from "next/link";
import { getSettings } from "@/lib/settings";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Logo } from "@/components/Logo";
import { EnamadSeal } from "@/components/public/EnamadSeal";
import { toPersianDigits } from "@/lib/format";
import { getCurrentCustomer, customerAuthAvailable } from "@/lib/customer-auth";

export const dynamic = "force-dynamic";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const [settings, customer] = await Promise.all([getSettings(), getCurrentCustomer()]);
  const year = 1404;
  const firstName = customer?.fullName.trim().split(/\s+/)[0] ?? "";

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-30 bg-bg/80 backdrop-blur border-b border-border">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <Logo size={36} />
            <span className="font-bold truncate">{settings.shopName}</span>
          </Link>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeToggle />
            {/* Staff login stays, demoted; icon-only on phones. */}
            <Link href="/login" className="btn-ghost text-sm px-2.5 sm:px-3" aria-label="ورود کارکنان" title="ورود کارکنان">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              </svg>
              <span className="hidden sm:inline">ورود کارکنان</span>
            </Link>
            {customer ? (
              <Link href="/account" className="btn-primary px-3 sm:px-4">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
                </svg>
                <span>پنل کاربری</span>
                {firstName && <span className="hidden sm:inline max-w-24 truncate opacity-80">· {firstName}</span>}
              </Link>
            ) : (
              customerAuthAvailable(settings) && (
                <Link href="/auth" className="btn-primary px-3 sm:px-4">ورود / ثبت‌نام</Link>
              )
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-border mt-12">
        <div className="max-w-6xl mx-auto px-4 py-8 flex flex-col sm:flex-row items-center justify-between gap-6 text-sm text-fg-muted">
          <div className="flex items-center gap-2">
            <Logo size={28} />
            <span>{settings.shopName}</span>
          </div>
          <div className="flex items-center gap-4">
            {settings.shopPhone && (
              <a href={`tel:${settings.shopPhone}`} className="hover:text-brand dir-ltr">
                {toPersianDigits(settings.shopPhone)}
              </a>
            )}
            {settings.instagram && (
              <a href={`https://instagram.com/${settings.instagram.replace(/^@/, "")}`} target="_blank" rel="noopener" className="hover:text-brand">
                اینستاگرام
              </a>
            )}
          </div>
          <div className="flex items-center gap-4">
            <EnamadSeal id={settings.enamadId} code={settings.enamadCode} />
            <span className="text-xs">© {toPersianDigits(year)}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
