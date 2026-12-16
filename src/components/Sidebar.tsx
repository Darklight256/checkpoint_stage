"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { useEffect, useState } from "react";
import { LogoutButton } from "./LogoutButton";
import { ThemeToggle } from "./ThemeToggle";
import { Logo } from "./Logo";
import { toPersianDigits } from "@/lib/format";
import { reservationBadgeCount } from "@/actions/staff-reservations";

const NAV = [
  {href:"/admin/center",label:"مرکز مدیریت",icon:ChartIcon,group:"main",managerOnly:true},
  { href: "/panel", label: "داشبورد", icon: GridIcon, group: "main" },
  { href: "/reservations", label: "رزروها", icon: CalendarIcon, group: "main" },
  { href: "/customers", label: "مشتریان", icon: UsersIcon, group: "main" },
  { href: "/invoices", label: "فاکتورها", icon: ReceiptIcon, group: "main" },
  { href: "/menu-orders", label: "بوفه", icon: CupIcon, group: "main" },
  { href: "/expenses", label: "هزینه‌ها", icon: CashIcon, group: "main", managerOnly:true },
  { href: "/reports", label: "گزارش‌ها", icon: ChartIcon, group: "main", managerOnly:true },
  { href: "/admin/bi", label: "داشبورد فروش", icon: ChartIcon, group: "admin", managerOnly: true },
  { href: "/admin/tracking", label: "ردیابی کارکنان", icon: PinIcon, group: "admin", managerOnly: true },
  { href: "/admin/tariffs", label: "تعرفه‌ها", icon: TagIcon, group: "admin", managerOnly: true },
  { href: "/admin/devices", label: "دستگاه‌ها", icon: GamepadIcon, group: "admin", managerOnly: true },
  { href: "/admin/games", label: "بازی‌ها و پلتفرم‌ها", icon: DiscIcon, group: "admin", managerOnly: true },
  { href: "/admin/menu", label: "منوی بوفه", icon: MenuIcon, group: "admin", managerOnly: true },
  { href: "/admin/cards", label: "کارت‌های واریز", icon: CardIcon, group: "admin", managerOnly: true },
  { href: "/admin/users", label: "کاربران", icon: UserIcon, group: "admin", managerOnly: true },
  { href: "/admin/settings", label: "تنظیمات", icon: GearIcon, group: "admin", managerOnly: true },
];

interface SidebarProps {
  v2?: boolean;
  user: { fullName: string; username: string; role: string };
  shopName: string;
  // Today's remaining confirmed reservations (badge on "رزروها").
  reservationCount?: number;
}

export function Sidebar({ v2,user, shopName, reservationCount = 0 }: SidebarProps) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [count, setCount] = useState(reservationCount);
  useEffect(() => setCount(reservationCount), [reservationCount]);
  // The shared layout isn't re-rendered on soft navigation, so refetch the badge.
  useEffect(() => {
    let live = true;
    reservationBadgeCount()
      .then((n) => {
        if (live && n !== null) setCount(n);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pathname]);
  const isManager = user.role === "manager";
  const items = NAV.filter(n=>(v2||n.href!=="/admin/center")&&(!n.managerOnly||isManager));
  const main = items.filter((i) => i.group === "main");
  const admin = items.filter((i) => i.group === "admin");

  return (
    <>
      {/* Mobile top bar */}
      <div className="lg:hidden flex items-center justify-between px-4 h-14 bg-bg-card border-b border-border sticky top-0 z-30">
        <button
          onClick={() => setOpen(true)}
          className="btn-icon -mr-2"
          aria-label="منو"
        >
          <BurgerIcon />
        </button>
        <div className="font-semibold truncate">{shopName}</div>
        <ThemeToggle />
      </div>

      {/* Backdrop */}
      {open && (
        <div
          className="lg:hidden fixed inset-0 bg-black/50 z-40 animate-fade_in"
          onClick={() => setOpen(false)}
        />
      )}

      <aside
        className={cn(
          "fixed lg:sticky top-0 right-0 h-screen w-72 bg-bg-card border-l border-border",
          "flex flex-col z-50 transition-transform",
          open ? "translate-x-0" : "translate-x-full lg:translate-x-0",
        )}
      >
        <div className="px-5 py-5 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <Logo size={36} />
            <div className="min-w-0">
              <div className="font-semibold truncate text-sm">{shopName}</div>
              <div className="text-xs text-fg-muted">پنل مدیریت</div>
            </div>
          </div>
          <button
            onClick={() => setOpen(false)}
            className="lg:hidden btn-icon -ml-2"
            aria-label="بستن"
          >
            <XIcon />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          <div>
            <div className="px-3 mb-1 text-xs font-medium text-fg-subtle">عملیات روزانه</div>
            <div className="space-y-0.5">
              {main.map((item) => {
                const active = pathname === item.href ||
                  (item.href !== "/" && pathname.startsWith(item.href));
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className={cn("nav-link", active && "active")}
                  >
                    <Icon />
                    <span>{item.label}</span>
                    {item.href === "/reservations" && count > 0 && (
                      <span className="mr-auto min-w-5 h-5 px-1.5 rounded-full bg-brand text-white text-[11px] leading-5 text-center tabular-nums">
                        {toPersianDigits(count)}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>

          {admin.length > 0 && (
            <div>
              <div className="px-3 mb-1 text-xs font-medium text-fg-subtle">مدیریت</div>
              <div className="space-y-0.5">
                {admin.map((item) => {
                  const active = pathname.startsWith(item.href);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className={cn("nav-link", active && "active")}
                    >
                      <Icon />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </nav>

        <div className="border-t border-border p-3 space-y-2">
          <div className="flex items-center gap-3 px-2 py-2">
            <div className="h-9 w-9 rounded-full bg-bg-subtle flex items-center justify-center text-sm font-medium shrink-0">
              {user.fullName.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{user.fullName}</div>
              <div className="text-xs text-fg-muted truncate">
                {user.role === "manager" ? "مدیر" : "اپراتور"}
              </div>
            </div>
            <ThemeToggle />
          </div>
          <LogoutButton />
        </div>
      </aside>
    </>
  );
}

// ─── Icons ───
function GridIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}
function UsersIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}
function ReceiptIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 2h16v20l-3-2-3 2-3-2-3 2-3-2-1 2z" />
      <line x1="9" y1="8" x2="15" y2="8" />
      <line x1="9" y1="12" x2="15" y2="12" />
      <line x1="9" y1="16" x2="13" y2="16" />
    </svg>
  );
}
function CalendarIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <path d="M9 16l2 2 4-4" />
    </svg>
  );
}
function DiscIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="12" r="3" />
      <path d="M6.5 12a5.5 5.5 0 0 1 5.5-5.5" />
    </svg>
  );
}
function ChartIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3v18h18" />
      <path d="M18 9l-5 5-3-3-4 4" />
    </svg>
  );
}
function CashIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
function TagIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  );
}
function GamepadIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="6" y1="11" x2="10" y2="11" />
      <line x1="8" y1="9" x2="8" y2="13" />
      <line x1="15" y1="12" x2="15.01" y2="12" />
      <line x1="18" y1="10" x2="18.01" y2="10" />
      <path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z" />
    </svg>
  );
}
function CupIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
      <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8z" />
      <line x1="6" y1="2" x2="6" y2="4" />
      <line x1="10" y1="2" x2="10" y2="4" />
      <line x1="14" y1="2" x2="14" y2="4" />
    </svg>
  );
}
function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="8" y1="6" x2="21" y2="6" />
      <line x1="8" y1="12" x2="21" y2="12" />
      <line x1="8" y1="18" x2="21" y2="18" />
      <line x1="3" y1="6" x2="3.01" y2="6" />
      <line x1="3" y1="12" x2="3.01" y2="12" />
      <line x1="3" y1="18" x2="3.01" y2="18" />
    </svg>
  );
}
function UserIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}
function CardIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="2" y1="10" x2="22" y2="10" />
    </svg>
  );
}
function PinIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}
function GearIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}
function BurgerIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  );
}
function XIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
