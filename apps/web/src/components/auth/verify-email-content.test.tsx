import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/messages";
import { profileMessages } from "@/lib/profile-messages";
import { VerifyEmailContent } from "./verify-email-content";

const mocks = vi.hoisted(() => ({
  status: "unauthenticated" as "loading" | "authenticated" | "unauthenticated",
  verifyEmail: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ status: mocks.status }),
}));

vi.mock("@/lib/profile-api", () => ({
  verifyEmail: mocks.verifyEmail,
}));

beforeEach(() => {
  mocks.status = "unauthenticated";
  mocks.verifyEmail.mockReset();
  mocks.verifyEmail.mockResolvedValue(undefined);
});

describe("VerifyEmailContent", () => {
  it("links anonymous users to login with next-step copy after verification", async () => {
    render(<VerifyEmailContent token="valid-token" />);

    expect(await screen.findByText(profileMessages.verifyEmailSuccess)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: profileMessages.loginLink }),
    ).toHaveAttribute("href", "/login");
    expect(
      screen.getByText(profileMessages.verifyEmailLoginHint),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: profileMessages.verifyEmailSecurityCta }),
    ).not.toBeInTheDocument();
  });

  it("links authenticated users to the profile security page", async () => {
    mocks.status = "authenticated";

    render(<VerifyEmailContent token="valid-token" />);

    expect(await screen.findByText(profileMessages.verifyEmailSuccess)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: profileMessages.verifyEmailSecurityCta }),
    ).toHaveAttribute("href", "/profile/security");
    expect(
      screen.queryByRole("link", { name: profileMessages.loginLink }),
    ).not.toBeInTheDocument();
  });

  it("waits for the auth state before choosing the primary action", async () => {
    mocks.status = "loading";

    render(<VerifyEmailContent token="valid-token" />);

    expect(await screen.findByText(profileMessages.verifyEmailSuccess)).toBeInTheDocument();
    expect(screen.getByText(messages.loading)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows the missing-token message without calling the API", () => {
    render(<VerifyEmailContent token="" />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      profileMessages.verifyEmailMissingToken,
    );
    expect(mocks.verifyEmail).not.toHaveBeenCalled();
  });
});
