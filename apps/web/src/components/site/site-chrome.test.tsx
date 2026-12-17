import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { messages } from "@/lib/messages";

const mocks = vi.hoisted(() => ({
  pathname: "/",
  replace: vi.fn(),
  logout: vi.fn(),
  user: null as
    | null
    | {
        id: string;
        email: string;
        displayName: string | null;
        role: string;
        emailVerifiedAt: string | null;
        createdAt: string;
      },
}));

const authenticatedUser = {
  id: "user-1",
  email: "user@example.com",
  displayName: "کاربر نمونه",
  role: "USER",
  emailVerifiedAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2025-12-01T00:00:00.000Z",
};

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ user: mocks.user, logout: mocks.logout }),
}));

beforeEach(() => {
  mocks.pathname = "/";
  mocks.user = null;
  mocks.replace.mockReset();
  mocks.logout.mockReset();
  mocks.logout.mockResolvedValue(undefined);
});

describe("SiteHeader", () => {
  it("renders brand and navigation links", () => {
    render(<SiteHeader />);
    expect(screen.getByText("سیگنالو")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "بلاگ" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ثبت‌نام" })).toBeInTheDocument();
  });

  it("marks active nav link", () => {
    render(<SiteHeader />);
    expect(screen.getByRole("link", { name: "خانه" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens the mobile menu and keeps it open on mousedown of a nav link", async () => {
    const user = userEvent.setup();
    render(<SiteHeader />);

    const menuButton = screen.getByRole("button", {
      name: messages.siteMenu,
    });

    // 44px touch target (issue #46): the visual icon stays small, the button
    // itself must meet the project minimum.
    expect(menuButton).toHaveClass("h-11", "w-11");

    // The mobile nav (id="site-mobile-nav") is closed initially. Note the
    // desktop nav renders the same links, so scope queries to the panel.
    expect(document.getElementById("site-mobile-nav")).not.toBeInTheDocument();

    await user.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");

    const panel = document.getElementById("site-mobile-nav");
    expect(panel).toBeInTheDocument();
    const featuresLink = within(panel as HTMLElement).getByRole("link", {
      name: "قابلیت‌ها",
    });

    // On touch devices `mousedown` fires before `click`. It must not close
    // the menu, otherwise the link unmounts and the tap never navigates.
    fireEvent.mouseDown(featuresLink);

    expect(document.getElementById("site-mobile-nav")).toBeInTheDocument();
    expect(menuButton).toHaveAttribute("aria-expanded", "true");
  });

  it("closes the mobile menu on mousedown outside the header", async () => {
    const user = userEvent.setup();
    render(<SiteHeader />);

    const menuButton = screen.getByRole("button", {
      name: messages.siteMenu,
    });

    await user.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");

    fireEvent.mouseDown(document.body);

    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(
      document.getElementById("site-mobile-nav"),
    ).not.toBeInTheDocument();
  });

  it("renders the dashboard link from messages for authenticated users", () => {
    mocks.user = authenticatedUser;
    render(<SiteHeader />);

    expect(
      screen.getByRole("link", { name: messages.dashboard }),
    ).toHaveAttribute("href", "/dashboard");
  });

  it("disables logout with a pending label and ignores a second click", async () => {
    mocks.user = authenticatedUser;
    let resolveLogout!: () => void;
    mocks.logout.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveLogout = resolve;
        }),
    );
    const user = userEvent.setup();
    render(<SiteHeader />);

    const logoutButton = screen.getByRole("button", {
      name: messages.logout,
    });
    await user.click(logoutButton);

    expect(logoutButton).toBeDisabled();
    expect(logoutButton).toHaveTextContent(messages.loggingOut);

    await user.click(logoutButton);
    expect(mocks.logout).toHaveBeenCalledTimes(1);

    resolveLogout();
    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/login");
    });
  });
});

describe("SiteFooter", () => {
  it("renders footer sections", () => {
    render(<SiteFooter />);
    expect(screen.getByText("شرایط استفاده")).toBeInTheDocument();
    expect(screen.getByText("حریم خصوصی")).toBeInTheDocument();
  });

  it("gives footer links a 44px touch target", () => {
    render(<SiteFooter />);

    expect(
      screen.getByRole("link", { name: "شرایط استفاده" }),
    ).toHaveClass("min-h-11");
  });
});
