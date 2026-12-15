import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminMessages } from "@/lib/admin-messages";
import { RequireAdmin } from "./require-admin";

const mocks = vi.hoisted(() => ({
  status: "loading" as "loading" | "authenticated" | "unauthenticated",
  user: null as { role: "USER" | "ADMIN" } | null,
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ status: mocks.status, user: mocks.user }),
}));

beforeEach(() => {
  mocks.status = "loading";
  mocks.user = null;
  mocks.replace.mockReset();
});

describe("RequireAdmin", () => {
  it("renders loading while the session is being restored", () => {
    render(
      <RequireAdmin>
        <p>admin content</p>
      </RequireAdmin>,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      adminMessages.loading,
    );
    expect(screen.queryByText("admin content")).not.toBeInTheDocument();
  });

  it("redirects unauthenticated visitors to login", async () => {
    mocks.status = "unauthenticated";

    render(
      <RequireAdmin>
        <p>admin content</p>
      </RequireAdmin>,
    );

    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/login");
    });
    expect(screen.queryByText("admin content")).not.toBeInTheDocument();
  });

  it("shows the access-denied panel for a non-admin user", () => {
    mocks.status = "authenticated";
    mocks.user = { role: "USER" };

    render(
      <RequireAdmin>
        <p>admin content</p>
      </RequireAdmin>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      adminMessages.accessDeniedTitle,
    );
    expect(
      screen.getByRole("link", { name: adminMessages.goHome }),
    ).toHaveAttribute("href", "/dashboard");
    expect(screen.queryByText("admin content")).not.toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("renders children for an admin user", () => {
    mocks.status = "authenticated";
    mocks.user = { role: "ADMIN" };

    render(
      <RequireAdmin>
        <p>admin content</p>
      </RequireAdmin>,
    );

    expect(screen.getByText("admin content")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
