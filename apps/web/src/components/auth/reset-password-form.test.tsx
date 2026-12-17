import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { profileMessages } from "@/lib/profile-messages";
import { ResetPasswordForm } from "./reset-password-form";

const mocks = vi.hoisted(() => ({
  resetPassword: vi.fn(),
}));

vi.mock("@/lib/profile-api", () => ({
  resetPassword: mocks.resetPassword,
}));

beforeEach(() => {
  mocks.resetPassword.mockReset();
  mocks.resetPassword.mockResolvedValue(undefined);
});

describe("ResetPasswordForm", () => {
  it("moves focus to the new-password field on an empty submit", async () => {
    const user = userEvent.setup();

    render(<ResetPasswordForm token="token-1" />);

    await user.click(
      screen.getByRole("button", { name: profileMessages.resetSubmit }),
    );

    expect(
      screen.getByLabelText(profileMessages.newPassword),
    ).toHaveFocus();
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });

  it("focuses the confirmation field when only it is invalid", async () => {
    const user = userEvent.setup();

    render(<ResetPasswordForm token="token-1" />);

    await user.type(
      screen.getByLabelText(profileMessages.newPassword),
      "new-password-1",
    );
    await user.type(
      screen.getByLabelText(profileMessages.confirmPassword),
      "different-password",
    );

    await user.click(
      screen.getByRole("button", { name: profileMessages.resetSubmit }),
    );

    expect(
      screen.getByLabelText(profileMessages.confirmPassword),
    ).toHaveFocus();
    expect(
      screen.getByText(profileMessages.passwordMismatch),
    ).toBeInTheDocument();
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });

  it("keeps the confirmation error while the value is still mismatched", async () => {
    const user = userEvent.setup();

    render(<ResetPasswordForm token="token-1" />);

    await user.type(
      screen.getByLabelText(profileMessages.newPassword),
      "new-password-1",
    );
    await user.type(
      screen.getByLabelText(profileMessages.confirmPassword),
      "different-password",
    );
    await user.click(
      screen.getByRole("button", { name: profileMessages.resetSubmit }),
    );

    await user.type(
      screen.getByLabelText(profileMessages.confirmPassword),
      "x",
    );

    expect(
      screen.getByText(profileMessages.passwordMismatch),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(profileMessages.confirmPassword),
    ).toHaveAttribute("aria-invalid", "true");
  });
});
