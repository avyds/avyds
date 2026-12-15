"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { profileMessages } from "@/lib/profile-messages";

const tabs = [
  {
    href: "/profile",
    label: profileMessages.tabProfile,
    isActive: (pathname: string) => pathname === "/profile",
  },
  {
    href: "/profile/security",
    label: profileMessages.tabSecurity,
    isActive: (pathname: string) => pathname.startsWith("/profile/security"),
  },
  {
    href: "/profile/subscription",
    label: profileMessages.tabSubscription,
    isActive: (pathname: string) =>
      pathname.startsWith("/profile/subscription"),
  },
  {
    href: "/profile/payments",
    label: profileMessages.tabPayments,
    isActive: (pathname: string) => pathname.startsWith("/profile/payments"),
  },
  {
    href: "/profile/api-keys",
    label: profileMessages.tabApiKeys,
    isActive: (pathname: string) => pathname.startsWith("/profile/api-keys"),
  },
];

export function ProfileTabs() {
  const pathname = usePathname();

  return (
    <nav aria-label={profileMessages.profileTitle} className="-mx-1 overflow-x-auto pb-1">
      <ul className="flex min-w-max items-center gap-1">
        {tabs.map((tab) => {
          const isActive = tab.isActive(pathname);

          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={isActive ? "page" : undefined}
                className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors duration-200 ${
                  isActive
                    ? "bg-ink text-paper shadow-[0_10px_24px_-14px_rgba(20,24,21,0.9)]"
                    : "text-muted hover:bg-ink/5 hover:text-ink"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    isActive ? "bg-mint-400" : "bg-transparent"
                  }`}
                />
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
