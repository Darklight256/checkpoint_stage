"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

const ITEMS = [
  {href:"/account/club",label:"باشگاه"},
  { href: "/account", label: "داشبورد", exact: true },
  { href: "/account/reservations", label: "رزروهای من" },
  { href: "/reserve", label: "رزرو جدید" },
  { href: "/account/profile", label: "مشخصات من" },
];

// Pill tabs; scroll horizontally on narrow phones (the active pill is kept in view).
export function AccountNav({v2}:{v2?:boolean}) {
  const pathname = usePathname();
  const activeRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav className="-mx-4 px-4 flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
      {ITEMS.filter(n=>v2||n.href!=="/account/club").map((it) => {
        const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
        return (
          <Link
            key={it.href}
            ref={active ? activeRef : undefined}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium border transition-colors",
              active ? "bg-brand text-white border-brand" : "bg-bg-card text-fg-muted border-border hover:text-fg hover:border-border-strong",
            )}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
