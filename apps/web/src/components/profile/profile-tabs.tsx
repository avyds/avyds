"use client";

import { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useScrollActiveIntoView } from "@/hooks/use-scroll-active-into-view";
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
  const scrollContainerRef = useRef<HTMLElement>(null);
  const activeTabRef = useRef<HTMLAnchorElement>(null);

  useScrollActiveIntoView(scrollContainerRef, activeTabRef, pathname);

  return (
    <nav
      ref={scrollContainerRef}
      aria-label={profileMessages.profileTitle}
      tabIndex={0}
      className="-mx-1 overflow-x-auto rounded-xl pb-1 focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <ul className="flex min-w-max items-center gap-1">
        {tabs.map((tab) => {
          const isActive = tab.isActive(pathname);

          return (
            <li key={tab.href}>
              <Link
                ref={isActive ? activeTabRef : undefined}
                href={tab.href}
                aria-current={isActive ? "page" : undefined}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors duration-200 ${
                  isActive
                    ? "bg-ink text-paper shadow-raise"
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
