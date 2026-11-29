"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import NotificationBell from "@/components/NotificationBell";
import { BrandLogo } from "@/components/BrandLogo";

export type HeaderItem = {
  href: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
};

// Two-row header shared by the host and cleaner layouts: brand + menu +
// profile picture on top, the main tabs underneath. Uses logical (start/end)
// utilities only, so Hebrew mirrors it right-to-left with no extra code. The
// callers own their own i18n and sign-out flow and pass the menu body in.
export default function AppHeader({
  userId,
  items,
  profileHref,
  profileMatch,
  profileLabel,
  avatarUrl,
  userName,
  menuLabel,
  children,
}: {
  userId: string;
  items: HeaderItem[];
  profileHref: string;
  profileMatch: string[];
  profileLabel: string;
  avatarUrl: string | null;
  userName: string;
  menuLabel: string;
  children: (close: () => void) => React.ReactNode;
}) {
  const pathname = usePathname() ?? "";
  // Only one of the bell / account menu is open at a time.
  const [openPanel, setOpenPanel] = useState<"bell" | "menu" | null>(null);
  const menuOpen = openPanel === "menu";
  const onProfile = profileMatch.some((p) => pathname === p || pathname.startsWith(p + "/"));
  const initial = (userName.trim().charAt(0) || "?").toUpperCase();

  return (
    <header className="fixed top-0 inset-x-0 z-40 bg-white border-b border-gray-200">
      <div className="relative flex items-center justify-between ps-5 pe-3.5 h-12">
        <BrandLogo />

        <div className="flex items-center gap-0.5">
          <NotificationBell
            userId={userId}
            open={openPanel === "bell"}
            onToggle={() => setOpenPanel((p) => (p === "bell" ? null : "bell"))}
            onClose={() => setOpenPanel(null)}
          />
          <button
            type="button"
            onClick={() => setOpenPanel((p) => (p === "menu" ? null : "menu"))}
            aria-label={menuLabel}
            aria-expanded={menuOpen}
            className={`w-10 h-10 rounded-xl flex items-center justify-center text-gray-900 transition-colors ${
              menuOpen ? "bg-gray-100" : "hover:bg-gray-100"
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>

          <Link
            href={profileHref}
            aria-label={profileLabel}
            className={`ms-1.5 w-8 h-8 rounded-lg overflow-hidden bg-gray-100 text-gray-900 font-bold text-sm flex items-center justify-center shrink-0 ${
              onProfile ? "ring-2 ring-gray-900 ring-offset-1" : ""
            }`}
          >
            {avatarUrl ? (
              <Image src={avatarUrl} alt="" width={36} height={36} className="object-cover w-full h-full" />
            ) : (
              initial
            )}
          </Link>
        </div>

        {menuOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpenPanel(null)} />
            <div className="absolute end-3 top-full mt-1 w-56 bg-white rounded-xl shadow-lg border border-gray-200 z-50 p-4 flex flex-col gap-3">
              {children(() => setOpenPanel(null))}
            </div>
          </>
        )}
      </div>

      <nav className="flex h-14 items-stretch justify-around lg:justify-center lg:gap-4 px-2">
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`relative flex-1 lg:flex-none flex flex-col lg:flex-row items-center justify-center lg:gap-2 px-2 lg:px-5 transition-colors ${
                active
                  ? "text-gray-900 font-bold after:absolute after:bottom-0 after:left-1/2 after:h-0.5 after:w-9 after:-translate-x-1/2 after:bg-gray-900"
                  : "text-gray-500 font-medium hover:text-gray-900"
              }`}
            >
              <span className="relative w-5 h-5 shrink-0">
                {item.icon}
                {!!item.badge && item.badge > 0 && (
                  <span className="absolute -top-1.5 -end-2.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center text-[10px] font-bold text-white bg-red-600 rounded-full">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className="text-[11px] lg:text-sm mt-0.5 lg:mt-0">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
