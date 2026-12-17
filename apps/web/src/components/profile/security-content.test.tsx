import { render, screen } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { profileMessages } from "@/lib/profile-messages";
import ProfileLayout from "@/app/(dashboard)/profile/layout";
import { SecurityContent } from "./security-content";

const mocks = vi.hoisted(() => ({
  listSessions: vi.fn(),
  revokeSession: vi.fn(),
  logoutAllSessions: vi.fn(),
  changePassword: vi.fn(),
  requestEmailChange: vi.fn(),
  resendVerificationEmail: vi.fn(),
  requestAccountDeletion: vi.fn(),
  replace: vi.fn(),
  clearSession: vi.fn(),
}));

vi.mock("@/lib/profile-api", () => ({
  listSessions: mocks.listSessions,
  revokeSession: mocks.revokeSession,
  logoutAllSessions: mocks.logoutAllSessions,
  changePassword: mocks.changePassword,
  requestEmailChange: mocks.requestEmailChange,
  resendVerificationEmail: mocks.resendVerificationEmail,
  requestAccountDeletion: mocks.requestAccountDeletion,
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/profile/security",
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: Omit<ComponentProps<"a">, "href"> & {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({
    user: {
      id: "user-1",
      email: "user@example.com",
      displayName: null,
      role: "USER",
      emailVerifiedAt: "2026-01-01T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    clearSession: mocks.clearSession,
  }),
}));

function headingOutline(): number[] {
  return Array.from(
    document.querySelectorAll<HTMLHeadingElement>("h1, h2, h3, h4, h5, h6"),
  ).map((heading) => Number(heading.tagName.slice(1)));
}

function expectNoSkippedLevels(outline: number[]) {
  expect(outline[0]).toBe(1);

  outline.slice(1).forEach((level, index) => {
    expect(level - outline[index]).toBeLessThanOrEqual(1);
  });
}

beforeEach(() => {
  mocks.listSessions.mockReset();
  mocks.replace.mockReset();
  mocks.clearSession.mockReset();
  mocks.listSessions.mockResolvedValue({ sessions: [] });
});

describe("SecurityContent", () => {
  it("renders an H1 → H2 → H3 outline without skipped levels", async () => {
    render(
      <ProfileLayout>
        <SecurityContent />
      </ProfileLayout>,
    );

    await screen.findByText(profileMessages.sessionsEmpty);

    const outline = headingOutline();

    expect(outline).toEqual([1, 2, 3, 3, 3, 3, 3]);
    expectNoSkippedLevels(outline);
  });
});
