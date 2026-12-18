"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BrandLink } from "@/components/brand/brand-mark";
import { LogOutIcon, ShieldCheckIcon } from "@/components/ui/icons";
import { useScrollActiveIntoView } from "@/hooks/use-scroll-active-into-view";
import { adminMessages } from "@/lib/admin-messages";
import { useAuth } from "@/providers/auth-provider";

interface AdminNavItem {
  href: string;
  label: string;
  isActive: (pathname: string) => boolean;
}

const navigation: AdminNavItem[] = [
  {
    href: "/admin",
    label: adminMessages.navOverview,
    isActive: (pathname) => pathname === "/admin",
  },
  {
    href: "/admin/users",
    label: adminMessages.navUsers,
    isActive: (pathname) => pathname.startsWith("/admin/users"),
  },
  {
    href: "/admin/subscriptions",
    label: adminMessages.navSubscriptions,
    isActive: (pathname) => pathname.startsWith("/admin/subscriptions"),
  },
  {
    href: "/admin/payments",
    label: adminMessages.navPayments,
    isActive: (pathname) => pathname.startsWith("/admin/payments"),
  },
  {
    href: "/admin/plans",
    label: adminMessages.navPlans,
    isActive: (pathname) => pathname.startsWith("/admin/plans"),
  },
  {
    href: "/admin/jobs",
    label: adminMessages.navJobs,
    isActive: (pathname) => pathname.startsWith("/admin/jobs"),
  },
  {
    href: "/admin/blog",
    label: adminMessages.navBlog,
    isActive: (pathname) => pathname.startsWith("/admin/blog"),
  },
  {
    href: "/admin/audit",
    label: adminMessages.navAudit,
    isActive: (pathname) => pathname.startsWith("/admin/audit"),
  },
  {
    href: "/admin/operations",
    label: adminMessages.navOperations,
    isActive: (pathname) => pathname.startsWith("/admin/operations"),
  },
];

const activeLinkClasses =
  "bg-ink text-paper shadow-raise";
const idleLinkClasses = "text-muted hover:bg-ink/5 hover:text-ink";

export function AdminShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const scrollContainerRef = useRef<HTMLElement>(null);
  const activeTabRef = useRef<HTMLAnchorElement>(null);

  useScrollActiveIntoView(scrollContainerRef, activeTabRef, pathname);

  async function handleLogout() {
    setIsLoggingOut(true);

    try {
      await logout();
    } catch {
      // The provider clears the local session even when the request fails.
    } finally {
      router.replace("/login");
    }
  }

  return (
    <div className="relative min-h-screen overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:start-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-xl focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-paper focus:shadow-lg"
      >
        {adminMessages.skipToContent}
      </a>

      <header className="sticky top-0 z-40 border-b border-line/80 bg-paper/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <BrandLink />

          <span className="hidden items-center gap-1.5 rounded-full border border-line bg-canvas/80 px-3 py-1 text-caption font-bold text-ink-soft sm:inline-flex">
            <ShieldCheckIcon className="h-3.5 w-3.5 text-mint-700" />
            {adminMessages.title}
          </span>

          <div className="ms-auto flex items-center gap-2">
            <span className="flex items-center gap-2 rounded-full border border-line bg-paper/80 p-1 sm:py-1 sm:pe-3 sm:ps-1">
              <span
                aria-hidden="true"
                className="grid h-7 w-7 place-items-center rounded-full bg-ink text-caption font-black text-mint-300"
              >
                {(user?.email ?? "A").charAt(0).toUpperCase()}
              </span>
              <span
                aria-label={adminMessages.account}
                dir="ltr"
                title={user?.email}
                className="hidden max-w-44 truncate text-xs font-medium text-muted sm:inline"
              >
                {user?.email}
              </span>
            </span>

            <Link href="/dashboard" className="btn-secondary px-3 py-2 text-xs">
              {adminMessages.backToApp}
            </Link>

            <button
              type="button"
              onClick={() => {
                void handleLogout();
              }}
              disabled={isLoggingOut}
              className="btn-secondary gap-1.5 px-3 py-2 text-xs"
            >
              <LogOutIcon className="h-4 w-4 -scale-x-100" />
              {isLoggingOut ? adminMessages.loggingOut : adminMessages.logout}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:py-8">
        <aside className="hidden w-56 shrink-0 lg:block">
          <nav
            aria-label={adminMessages.navLabel}
            className="sticky top-24 space-y-1 rounded-2xl border border-line bg-paper p-2 shadow-card"
          >
            {navigation.map((item) => {
              const isActive = item.isActive(pathname);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold transition-colors duration-200 ${
                    isActive ? activeLinkClasses : idleLinkClasses
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      isActive ? "bg-mint-400" : "bg-transparent"
                    }`}
                  />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0 flex-1">
          <nav
            ref={scrollContainerRef}
            aria-label={adminMessages.navLabel}
            tabIndex={0}
            className="mb-5 flex items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-paper p-1.5 shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 lg:hidden"
          >
            {navigation.map((item) => {
              const isActive = item.isActive(pathname);

              return (
                <Link
                  key={item.href}
                  ref={isActive ? activeTabRef : undefined}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ${
                    isActive ? activeLinkClasses : idleLinkClasses
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <main id="main-content" className="animate-rise space-y-6">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
