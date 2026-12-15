import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/messages";
import { AppShell } from "./app-shell";

const mocks = vi.hoisted(() => ({
  pathname: "/dashboard",
  replace: vi.fn(),
  logout: vi.fn(),
  user: {
    id: "user-1",
    email: "user@example.com",
    displayName: null,
    role: "USER",
    emailVerifiedAt: "2026-01-01T00:00:00.000Z",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ user: mocks.user, logout: mocks.logout }),
}));

beforeEach(() => {
  mocks.pathname = "/dashboard";
  mocks.replace.mockReset();
  mocks.logout.mockReset();
  mocks.logout.mockResolvedValue(undefined);
});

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
});
