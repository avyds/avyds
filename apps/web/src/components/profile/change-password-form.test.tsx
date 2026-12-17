import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/messages";
import { profileMessages } from "@/lib/profile-messages";
import { ChangePasswordForm } from "./change-password-form";

const mocks = vi.hoisted(() => ({
  changePassword: vi.fn(),
}));

vi.mock("@/lib/profile-api", () => ({
  changePassword: mocks.changePassword,
}));

beforeEach(() => {
  mocks.changePassword.mockReset();
  mocks.changePassword.mockResolvedValue(undefined);
});

describe("ChangePasswordForm", () => {
  it("moves focus to the current-password field on an empty submit", async () => {
    const user = userEvent.setup();

    render(<ChangePasswordForm />);

    await user.click(
      screen.getByRole("button", { name: profileMessages.passwordChangeSubmit }),
    );

    expect(
      screen.getByLabelText(profileMessages.currentPassword),
    ).toHaveFocus();
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });

  it("keeps the new-password error while the value is still too short", async () => {
    const user = userEvent.setup();

    render(<ChangePasswordForm />);

    await user.click(
      screen.getByRole("button", { name: profileMessages.passwordChangeSubmit }),
    );

    await user.type(
      screen.getByLabelText(profileMessages.newPassword),
      "short",
    );

    expect(screen.getByText(messages.passwordTooShort)).toBeInTheDocument();
    expect(
      screen.getByLabelText(profileMessages.newPassword),
    ).toHaveAttribute("aria-invalid", "true");
  });

  it("focuses the confirmation field when the other fields are valid", async () => {
    const user = userEvent.setup();

    render(<ChangePasswordForm />);

    await user.type(
      screen.getByLabelText(profileMessages.currentPassword),
      "current-password",
    );
    await user.type(
      screen.getByLabelText(profileMessages.newPassword),
      "new-password-1",
    );
    await user.type(
      screen.getByLabelText(profileMessages.confirmPassword),
      "different-password",
    );

    await user.click(
      screen.getByRole("button", { name: profileMessages.passwordChangeSubmit }),
    );

    expect(
      screen.getByLabelText(profileMessages.confirmPassword),
    ).toHaveFocus();
    expect(
      screen.getByText(profileMessages.passwordMismatch),
    ).toBeInTheDocument();
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
});
