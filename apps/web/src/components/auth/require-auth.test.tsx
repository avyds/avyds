import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/messages";
import { RequireAuth } from "./require-auth";

const mocks = vi.hoisted(() => ({
  status: "loading" as "loading" | "authenticated" | "unauthenticated",
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ status: mocks.status }),
}));

beforeEach(() => {
  mocks.status = "loading";
  mocks.replace.mockReset();
});

describe("RequireAuth", () => {
  it("renders loading while the session is being restored", () => {
    render(
      <RequireAuth>
        <p>protected content</p>
      </RequireAuth>,
    );

    expect(screen.getByRole("status")).toHaveTextContent(messages.loading);
    expect(screen.queryByText("protected content")).not.toBeInTheDocument();
  });

  it("redirects unauthenticated users to the login page", async () => {
    mocks.status = "unauthenticated";

    render(
      <RequireAuth>
        <p>protected content</p>
      </RequireAuth>,
    );

    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/login");
    });
    expect(screen.queryByText("protected content")).not.toBeInTheDocument();
  });

  it("renders children for an authenticated user", () => {
    mocks.status = "authenticated";

    render(
      <RequireAuth>
        <p>protected content</p>
      </RequireAuth>,
    );

    expect(screen.getByText("protected content")).toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
