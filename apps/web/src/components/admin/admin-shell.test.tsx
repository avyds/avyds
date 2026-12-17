import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { adminMessages } from "@/lib/admin-messages";
import { AdminShell } from "./admin-shell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
  } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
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

describe("AdminShell", () => {
  it("keeps the mobile scrollable admin nav keyboard-scrollable", () => {
    render(
      <AdminShell>
        <p>admin content</p>
      </AdminShell>,
    );

    const navigations = screen.getAllByRole("navigation", {
      name: adminMessages.navLabel,
    });
    const scrollable = navigations.filter(
      (navigation) => navigation.getAttribute("tabindex") === "0",
    );

    expect(scrollable).toHaveLength(1);
    expect(scrollable[0]).toHaveClass("overflow-x-auto");
    expect(screen.getByText("admin content")).toBeInTheDocument();
  });
});
