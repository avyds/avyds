import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicUser } from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { profileMessages } from "@/lib/profile-messages";
import { EmailChangeForm } from "./email-settings";

const mocks = vi.hoisted(() => ({
  user: null as PublicUser | null,
  requestEmailChange: vi.fn(),
  resendVerificationEmail: vi.fn(),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ user: mocks.user }),
}));

vi.mock("@/lib/profile-api", () => ({
  requestEmailChange: mocks.requestEmailChange,
  resendVerificationEmail: mocks.resendVerificationEmail,
}));

const user: PublicUser = {
  id: "user-1",
  email: "user@example.com",
  displayName: "User",
  role: "USER",
  emailVerifiedAt: "2026-12-01T10:00:00.000Z",
  createdAt: "2026-11-01T10:00:00.000Z",
};

beforeEach(() => {
  mocks.user = user;
  mocks.requestEmailChange.mockReset();
  mocks.requestEmailChange.mockResolvedValue(undefined);
  mocks.resendVerificationEmail.mockReset();
});

describe("EmailChangeForm", () => {
  it("moves focus to the current-password field on an empty submit", async () => {
    const userEventSetup = userEvent.setup();

    render(<EmailChangeForm />);

    await userEventSetup.click(
      screen.getByRole("button", { name: profileMessages.emailChangeSubmit }),
    );

    expect(
      screen.getByLabelText(profileMessages.currentPassword),
    ).toHaveFocus();
    expect(mocks.requestEmailChange).not.toHaveBeenCalled();
  });

  it("focuses the email field when only it is invalid and keeps the error while invalid", async () => {
    const userEventSetup = userEvent.setup();

    render(<EmailChangeForm />);

    await userEventSetup.type(
      screen.getByLabelText(profileMessages.currentPassword),
      "current-password",
    );
    await userEventSetup.click(
      screen.getByRole("button", { name: profileMessages.emailChangeSubmit }),
    );

    const emailInput = screen.getByLabelText(profileMessages.newEmail);

    expect(emailInput).toHaveFocus();
    expect(screen.getByText(messages.emailRequired)).toBeInTheDocument();

    await userEventSetup.type(emailInput, "u");

    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(messages.emailInvalid)).toBeInTheDocument();
    expect(mocks.requestEmailChange).not.toHaveBeenCalled();
  });
});
