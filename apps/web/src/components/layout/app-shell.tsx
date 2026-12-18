"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BrandLink } from "@/components/brand/brand-mark";
import { LogOutIcon } from "@/components/ui/icons";
import { messages } from "@/lib/messages";
import { resendVerificationEmail } from "@/lib/profile-api";
import { getRequestErrorMessage } from "@/lib/profile-errors";
import { profileMessages } from "@/lib/profile-messages";
import { useAuth } from "@/providers/auth-provider";

const navigation = [
  {
    href: "/dashboard",
    label: messages.dashboard,
    isActive: (pathname: string) =>
      pathname === "/dashboard" || pathname === "/",
  },
  {
    href: "/forecast/new",
    label: messages.newForecast,
    isActive: (pathname: string) => pathname.startsWith("/forecast"),
  },
  {
    href: "/plans",
    label: messages.plans,
    isActive: (pathname: string) => pathname.startsWith("/plans"),
  },
];

function getMenuItems(container: HTMLElement | null): HTMLElement[] {
  if (!container) {
    return [];
  }

  return Array.from(
    container.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const focusLastMenuItemRef = useRef(false);

  useEffect(() => {
    if (!isMenuOpen) {
      return;
    }

    const menuItems = getMenuItems(menuRef.current);
    const initialItem = focusLastMenuItemRef.current
      ? menuItems[menuItems.length - 1]
      : menuItems[0];
    initialItem?.focus();

    function handlePointerDown(event: MouseEvent) {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      ) {
        setIsMenuOpen(false);
      }
    }

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMenuOpen]);

  function openMenu(focusLastItem: boolean) {
    focusLastMenuItemRef.current = focusLastItem;
    setIsMenuOpen(true);
  }

  function closeMenu() {
    setIsMenuOpen(false);
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const menuItems = getMenuItems(menuRef.current);

    if (menuItems.length === 0) {
      return;
    }

    const currentIndex = menuItems.indexOf(
      document.activeElement as HTMLElement,
    );

    switch (event.key) {
      case "ArrowDown": {
        event.preventDefault();
        const nextIndex =
          currentIndex < 0 ? 0 : (currentIndex + 1) % menuItems.length;
        menuItems[nextIndex]?.focus();
        break;
      }
      case "ArrowUp": {
        event.preventDefault();
        const nextIndex =
          currentIndex < 0
            ? menuItems.length - 1
            : (currentIndex - 1 + menuItems.length) % menuItems.length;
        menuItems[nextIndex]?.focus();
        break;
      }
      case "Home":
        event.preventDefault();
        menuItems[0]?.focus();
        break;
      case "End":
        event.preventDefault();
        menuItems[menuItems.length - 1]?.focus();
        break;
      case "Tab":
        // Let the browser move focus from the trigger, not from an item
        // that is about to unmount.
        closeMenu();
        menuButtonRef.current?.focus();
        break;
      default:
        break;
    }
  }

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

  async function handleResendVerification() {
    if (isResending) {
      return;
    }

    setIsResending(true);
    setResendStatus(null);
    setResendError(null);

    try {
      await resendVerificationEmail();
      setResendStatus(profileMessages.verificationSent);
    } catch (error) {
      setResendError(
        getRequestErrorMessage(error, profileMessages.resendVerificationError),
      );
    } finally {
      setIsResending(false);
    }
  }

  const displayName = user?.displayName?.trim() || user?.email || "";
  // The visible label must be part of the accessible name (WCAG 2.5.3,
  // axe label-content-name-mismatch). It is derived from state, so the name
  // stays stable when the visible span is hidden below the sm breakpoint.
  const accountMenuLabel = displayName
    ? `${profileMessages.accountMenu} — ${displayName}`
    : profileMessages.accountMenu;
  const avatarLabel = displayName.trim().charAt(0).toUpperCase() || "S";
  const showVerificationBanner = user !== null && user.emailVerifiedAt === null;

  return (
    <div className="relative min-h-screen overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:start-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-xl focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-paper focus:shadow-lg"
      >
        {messages.skipToContent}
      </a>

      <header className="sticky top-0 z-40 border-b border-line/80 bg-paper/85 backdrop-blur-xl">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <BrandLink href="/dashboard" />

            <nav
              aria-label={messages.mainNavigation}
              tabIndex={0}
              className="order-4 flex w-full items-center gap-1 overflow-x-auto rounded-xl pb-1 focus-visible:outline-2 focus-visible:outline-offset-2 md:order-none md:w-auto md:overflow-visible md:pb-0"
            >
              {navigation.map((item) => {
                const isActive = item.isActive(pathname);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors duration-200 ${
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
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="ms-auto flex items-center gap-2">
              <div ref={menuRef} className="relative">
                <button
                  ref={menuButtonRef}
                  type="button"
                  onClick={() => {
                    if (isMenuOpen) {
                      closeMenu();
                    } else {
                      openMenu(false);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "ArrowDown" ||
                      event.key === "ArrowUp"
                    ) {
                      event.preventDefault();
                      openMenu(event.key === "ArrowUp");
                    }
                  }}
                  aria-expanded={isMenuOpen}
                  aria-haspopup="menu"
                  aria-label={accountMenuLabel}
                  className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full border border-line bg-paper/80 p-1 sm:justify-start sm:py-1 sm:pe-3 sm:ps-1"
                >
                  <span
                    aria-hidden="true"
                    className="grid h-7 w-7 place-items-center rounded-full bg-mint-100 text-caption font-black uppercase text-mint-900"
                  >
                    {avatarLabel}
                  </span>
                  <span
                    dir="ltr"
                    title={user?.email}
                    className="hidden max-w-44 truncate text-xs font-medium text-muted sm:inline"
                  >
                    {displayName}
                  </span>
                </button>

                {isMenuOpen ? (
                  <div
                    role="menu"
                    aria-label={profileMessages.accountMenu}
                    onKeyDown={handleMenuKeyDown}
                    className="absolute end-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-line bg-paper p-1.5 shadow-float"
                  >
                    <div className="border-b border-line px-3 py-2.5">
                      <p className="truncate text-xs font-bold text-ink">
                        {user?.displayName || profileMessages.accountFallbackName}
                      </p>
                      <p
                        dir="ltr"
                        className="mt-0.5 truncate text-caption text-muted"
                        title={user?.email}
                      >
                        {user?.email}
                      </p>
                    </div>
                    <Link
                      role="menuitem"
                      tabIndex={-1}
                      href="/profile"
                      onClick={() => {
                        closeMenu();
                        menuButtonRef.current?.focus();
                      }}
                      className="flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-medium text-ink-soft hover:bg-canvas hover:text-ink"
                    >
                      {profileMessages.profileLink}
                    </Link>
                    <Link
                      role="menuitem"
                      tabIndex={-1}
                      href="/plans"
                      onClick={() => {
                        closeMenu();
                        menuButtonRef.current?.focus();
                      }}
                      className="flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-medium text-ink-soft hover:bg-canvas hover:text-ink"
                    >
                      {messages.plans}
                    </Link>
                    {user?.role === "ADMIN" ? (
                      <Link
                        role="menuitem"
                        tabIndex={-1}
                        href="/admin"
                        onClick={() => {
                          closeMenu();
                          menuButtonRef.current?.focus();
                        }}
                        className="flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-medium text-ink-soft hover:bg-canvas hover:text-ink"
                      >
                        {profileMessages.adminLink}
                      </Link>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={isLoggingOut}
                className="btn-secondary gap-1.5 px-3 py-2 text-xs"
              >
                <LogOutIcon className="h-4 w-4 -scale-x-100" />
                {isLoggingOut ? messages.loggingOut : messages.logout}
              </button>
            </div>
          </div>
        </div>
      </header>

      {showVerificationBanner ? (
        <aside aria-label={profileMessages.emailVerificationBanner}>
          <div className="border-b border-warning-200 bg-warning-50/90">
            <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 text-sm text-warning-900 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <p className="flex items-start gap-2.5 font-medium">
                <span
                  aria-hidden="true"
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-warning-500"
                />
                {profileMessages.emailVerificationBanner}
              </p>
              <div className="flex items-center gap-3">
                {resendStatus ? (
                  <span role="status" className="text-xs font-semibold">
                    {resendStatus}
                  </span>
                ) : null}
                {resendError ? (
                  <span
                    role="alert"
                    className="text-xs font-semibold text-danger-700"
                  >
                    {resendError}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    void handleResendVerification();
                  }}
                  disabled={isResending}
                  aria-busy={isResending}
                  className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-warning-300 bg-paper px-3 py-1.5 text-xs font-bold text-warning-900 transition-colors hover:bg-warning-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isResending
                    ? profileMessages.resendingVerification
                    : profileMessages.resendVerification}
                </button>
                <Link
                  href="/profile/security"
                  className="inline-flex min-h-11 shrink-0 items-center text-xs font-bold underline underline-offset-4"
                >
                  {profileMessages.tabSecurity}
                </Link>
              </div>
            </div>
          </div>
        </aside>
      ) : null}

      <main
        id="main-content"
        className="animate-rise relative mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-12"
      >
        {children}
      </main>

      <footer className="mx-auto w-full max-w-6xl px-4 pb-8 sm:px-6">
        <div className="flex flex-col gap-2 border-t border-line pt-5 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            {messages.appDescription}
          </p>
          <p
            dir="ltr"
            className="text-2xs font-bold uppercase tracking-[0.32em] text-muted"
          >
            Signalo
          </p>
        </div>
      </footer>
    </div>
  );
}
