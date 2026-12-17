"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BrandLink } from "@/components/brand/brand-mark";
import { messages } from "@/lib/messages";
import { useAuth } from "@/providers/auth-provider";
import { siteNavLinks } from "./site-nav";

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const menuRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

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

  const isAuthenticated = user !== null;

  return (
    <header
      ref={menuRef}
      className="sticky top-0 z-40 border-b border-line/80 bg-paper/85 backdrop-blur-xl"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <BrandLink href="/" />

        <nav
          aria-label={messages.mainNavigation}
          className="hidden items-center gap-1 md:flex"
        >
          {siteNavLinks.map((item) => {
            const isActive =
              pathname !== null &&
              (pathname === item.href || pathname.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full px-3.5 py-2 text-sm font-semibold transition-colors duration-200 ${
                  isActive
                    ? "bg-ink text-paper"
                    : "text-muted hover:bg-ink/5 hover:text-ink"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          {isAuthenticated ? (
            <>
              <Link
                href="/dashboard"
                className="hidden min-h-11 items-center rounded-full px-3.5 py-2 text-sm font-semibold text-muted transition-colors hover:text-ink sm:inline-flex"
              >
                {messages.dashboard}
              </Link>
              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                disabled={isLoggingOut}
                className="btn-secondary gap-1.5 px-3 py-2 text-xs"
              >
                {isLoggingOut ? messages.loggingOut : messages.logout}
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden min-h-11 items-center rounded-full px-3.5 py-2 text-sm font-semibold text-muted transition-colors hover:text-ink sm:inline-flex"
              >
                {messages.login}
              </Link>
              <Link href="/register" className="btn-primary px-4 py-2 text-xs sm:text-sm">
                {messages.register}
              </Link>
            </>
          )}

          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="site-mobile-nav"
            aria-label={messages.siteMenu}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-line bg-paper text-ink md:hidden"
          >
            <span aria-hidden="true" className="text-lg leading-none">
              {open ? "×" : "☰"}
            </span>
          </button>
        </div>
      </div>

      {open ? (
        <div className="border-t border-line/80 bg-paper md:hidden">
          <nav
            id="site-mobile-nav"
            aria-label={messages.mainNavigation}
            className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-3 sm:px-6"
          >
            {siteNavLinks.map((item) => {
              const isActive =
                pathname !== null &&
                (pathname === item.href || pathname.startsWith(`${item.href}/`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold hover:bg-canvas hover:text-ink ${
                    isActive ? "bg-ink/5 text-ink" : "text-ink-soft"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            {isAuthenticated ? (
              <>
                <Link
                  href="/dashboard"
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-ink-soft hover:bg-canvas hover:text-ink"
                >
                  {messages.dashboard}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void handleLogout();
                  }}
                  disabled={isLoggingOut}
                  className="flex min-h-11 items-center rounded-xl px-3 py-2 text-start text-sm font-semibold text-ink-soft hover:bg-canvas hover:text-ink"
                >
                  {isLoggingOut ? messages.loggingOut : messages.logout}
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-ink-soft hover:bg-canvas hover:text-ink"
                >
                  {messages.login}
                </Link>
                <Link
                  href="/register"
                  onClick={() => setOpen(false)}
                  className="flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-semibold text-ink-soft hover:bg-canvas hover:text-ink"
                >
                  {messages.register}
                </Link>
              </>
            )}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
