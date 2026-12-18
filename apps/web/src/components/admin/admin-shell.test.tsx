import type { AnchorHTMLAttributes, ReactNode, Ref } from "react";
import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adminMessages } from "@/lib/admin-messages";
import {
  installHorizontalScrollLayout,
  isRectWithin,
} from "@/test/horizontal-scroll-layout";
import { AdminShell } from "./admin-shell";

const navigation = vi.hoisted(() => ({ pathname: "/admin" }));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ref,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    ref?: Ref<HTMLAnchorElement>;
  } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} ref={ref} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({
    user: {
      id: "admin-1",
      email: "admin@example.com",
      displayName: null,
      role: "ADMIN",
      emailVerifiedAt: "2026-01-01T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    logout: vi.fn(),
  }),
}));

function renderShell() {
  render(
    <AdminShell>
      <p>admin content</p>
    </AdminShell>,
  );
}

function getMobileNav(): HTMLElement {
  const scrollable = screen
    .getAllByRole("navigation", { name: adminMessages.navLabel })
    .find((element) => element.classList.contains("overflow-x-auto"));

  if (!scrollable) {
    throw new Error("mobile admin nav not found");
  }

  return scrollable;
}

describe("AdminShell", () => {
  afterEach(() => {
    navigation.pathname = "/admin";
  });

  it("keeps the mobile scrollable admin nav keyboard-scrollable", () => {
    renderShell();

    const navigations = screen.getAllByRole("navigation", {
      name: adminMessages.navLabel,
    });
    const scrollable = navigations.filter(
      (element) => element.getAttribute("tabindex") === "0",
    );

    expect(scrollable).toHaveLength(1);
    expect(scrollable[0]).toHaveClass("overflow-x-auto");
    expect(screen.getByText("admin content")).toBeInTheDocument();
  });

  it("centres the active tab inside the 375px mobile nav on mount", () => {
    navigation.pathname = "/admin/audit";
    installHorizontalScrollLayout({ containerWidth: 375, itemWidth: 76 });

    renderShell();

    const mobileNav = getMobileNav();
    const activeTab = within(mobileNav).getByRole("link", {
      current: "page",
    });

    expect(mobileNav.scrollLeft).not.toBe(0);
    expect(
      isRectWithin(
        activeTab.getBoundingClientRect(),
        mobileNav.getBoundingClientRect(),
      ),
    ).toBe(true);
  });

  it("does not scroll when every tab already fits (desktop widths)", () => {
    navigation.pathname = "/admin/audit";
    installHorizontalScrollLayout({ containerWidth: 768, itemWidth: 76 });

    renderShell();

    expect(getMobileNav().scrollLeft).toBe(0);
  });
});
