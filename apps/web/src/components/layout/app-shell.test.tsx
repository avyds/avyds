import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/messages";
import { profileMessages } from "@/lib/profile-messages";
import { AppShell } from "./app-shell";

const mocks = vi.hoisted(() => ({
  pathname: "/dashboard",
  replace: vi.fn(),
  logout: vi.fn(),
  user: {
    id: "user-1",
    email: "user@example.com",
    displayName: null as string | null,
    role: "USER",
    emailVerifiedAt: "2026-01-01T00:00:00.000Z" as string | null,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    onClick,
    ...rest
  }: {
    href: string;
    children: ReactNode;
  } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a
      href={href}
      onClick={(event) => {
        onClick?.(event);
        // jsdom cannot navigate; keep the click assertion focused.
        event.preventDefault();
      }}
      {...rest}
    >
      {children}
    </a>
  ),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ user: mocks.user, logout: mocks.logout }),
}));

beforeEach(() => {
  mocks.pathname = "/dashboard";
  mocks.user.displayName = null;
  mocks.user.emailVerifiedAt = "2026-01-01T00:00:00.000Z";
  mocks.replace.mockReset();
  mocks.logout.mockReset();
  mocks.logout.mockResolvedValue(undefined);
});

function renderShell() {
  render(
    <AppShell>
      <p>page content</p>
    </AppShell>,
  );

  return screen.getByRole("button", {
    name: new RegExp(profileMessages.accountMenu),
  });
}

describe("AppShell", () => {
  it("renders the Persian navigation, account email, and children", () => {
    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    expect(
      screen.getByRole("link", { name: messages.dashboard }),
    ).toHaveAttribute("href", "/dashboard");
    expect(
      screen.getByRole("link", { name: messages.newForecast }),
    ).toHaveAttribute("href", "/forecast/new");
    expect(screen.getByRole("link", { name: messages.plans })).toHaveAttribute(
      "href",
      "/plans",
    );
    expect(screen.getByText(mocks.user.email)).toBeInTheDocument();
    expect(screen.getByText("page content")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: messages.dashboard }),
    ).toHaveAttribute("aria-current", "page");

    const navigation = screen.getByRole("navigation", {
      name: messages.mainNavigation,
    });

    expect(navigation).toHaveAttribute("tabindex", "0");

    // 44px touch targets (issue #46) for the account trigger and nav pills.
    expect(
      screen.getByRole("button", {
        name: new RegExp(profileMessages.accountMenu),
      }),
    ).toHaveClass("min-h-11");
    expect(
      screen.getByRole("link", { name: messages.newForecast }),
    ).toHaveClass("min-h-11");
  });

  it("includes the visible account label in the trigger's accessible name", () => {
    mocks.user.displayName = "Signal Tester";

    renderShell();

    const trigger = screen.getByRole("button", {
      name: new RegExp("Signal Tester"),
    });

    expect(trigger).toHaveAccessibleName(
      `${profileMessages.accountMenu} — Signal Tester`,
    );
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("highlights the section of the current path", () => {
    mocks.pathname = "/forecast/123";

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    expect(
      screen.getByRole("link", { name: messages.newForecast }),
    ).toHaveAttribute("aria-current", "page");
    expect(
      screen.getByRole("link", { name: messages.dashboard }),
    ).not.toHaveAttribute("aria-current");
  });

  it("logs out and redirects to the login page", async () => {
    const user = userEvent.setup();

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    await user.click(screen.getByRole("button", { name: messages.logout }));

    expect(mocks.logout).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/login");
    });
  });

  it("opens the account menu with focus on the first item and moves with arrows, Home and End", async () => {
    const user = userEvent.setup();
    const trigger = renderShell();

    await user.click(trigger);

    const menu = screen.getByRole("menu", {
      name: profileMessages.accountMenu,
    });
    const items = within(menu).getAllByRole("menuitem");
    expect(items[0]).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(items[1]).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(items[0]).toHaveFocus();

    await user.keyboard("{ArrowUp}");
    expect(items[1]).toHaveFocus();

    await user.keyboard("{Home}");
    expect(items[0]).toHaveFocus();

    await user.keyboard("{End}");
    expect(items[items.length - 1]).toHaveFocus();
  });

  it("opens the account menu from the keyboard, first item on ArrowDown and last on ArrowUp", async () => {
    const user = userEvent.setup();
    const trigger = renderShell();

    trigger.focus();
    await user.keyboard("{ArrowDown}");

    let items = within(
      screen.getByRole("menu", { name: profileMessages.accountMenu }),
    ).getAllByRole("menuitem");
    expect(items[0]).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();

    await user.keyboard("{ArrowUp}");

    items = within(
      screen.getByRole("menu", { name: profileMessages.accountMenu }),
    ).getAllByRole("menuitem");
    expect(items[items.length - 1]).toHaveFocus();
  });

  it("closes the account menu on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    const trigger = renderShell();

    await user.click(trigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("returns focus to the trigger when a menu item is selected", async () => {
    const user = userEvent.setup();
    const trigger = renderShell();

    await user.click(trigger);
    await user.click(
      screen.getByRole("menuitem", { name: profileMessages.profileLink }),
    );

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("exposes the verification banner as a named complementary landmark with its actions", () => {
    mocks.user.emailVerifiedAt = null;

    render(
      <AppShell>
        <p>page content</p>
      </AppShell>,
    );

    const banner = screen.getByRole("complementary", {
      name: profileMessages.emailVerificationBanner,
    });

    expect(
      within(banner).getByRole("link", { name: profileMessages.tabSecurity }),
    ).toHaveAttribute("href", "/profile/security");
    expect(
      within(banner).getByRole("button", {
        name: profileMessages.resendVerification,
      }),
    ).toBeInTheDocument();
  });

  it("renders no verification landmark for verified users", () => {
    renderShell();

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });
});
