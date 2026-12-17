import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { profileMessages } from "@/lib/profile-messages";
import { DeleteAccountCard } from "./delete-account-card";

const mocks = vi.hoisted(() => ({
  clearSession: vi.fn(),
  replace: vi.fn(),
  requestAccountDeletion: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ clearSession: mocks.clearSession }),
}));

vi.mock("@/lib/profile-api", () => ({
  requestAccountDeletion: mocks.requestAccountDeletion,
}));

beforeEach(() => {
  mocks.clearSession.mockReset();
  mocks.replace.mockReset();
  mocks.requestAccountDeletion.mockReset();
  mocks.requestAccountDeletion.mockResolvedValue(undefined);
});

describe("DeleteAccountCard", () => {
  it("moves focus to the password field on an empty submit", async () => {
    const user = userEvent.setup();

    render(<DeleteAccountCard />);

    await user.click(
      screen.getByRole("button", { name: profileMessages.deleteAccountSubmit }),
    );

    expect(
      screen.getByLabelText(profileMessages.currentPassword),
    ).toHaveFocus();
    expect(mocks.requestAccountDeletion).not.toHaveBeenCalled();
  });

  it("focuses the confirmation field when only it is invalid", async () => {
    const user = userEvent.setup();

    render(<DeleteAccountCard />);

    await user.type(
      screen.getByLabelText(profileMessages.currentPassword),
      "current-password",
    );
    await user.click(
      screen.getByRole("button", { name: profileMessages.deleteAccountSubmit }),
    );

    expect(
      screen.getByLabelText(profileMessages.deleteConfirmationLabel),
    ).toHaveFocus();
    expect(
      screen.getByText(profileMessages.deleteConfirmationError),
    ).toBeInTheDocument();
    expect(mocks.requestAccountDeletion).not.toHaveBeenCalled();
  });

  it("keeps the confirmation error while the phrase is still incomplete", async () => {
    const user = userEvent.setup();

    render(<DeleteAccountCard />);

    await user.type(
      screen.getByLabelText(profileMessages.currentPassword),
      "current-password",
    );
    await user.click(
      screen.getByRole("button", { name: profileMessages.deleteAccountSubmit }),
    );

    const confirmationInput = screen.getByLabelText(
      profileMessages.deleteConfirmationLabel,
    );

    await user.type(confirmationInput, "DEL");

    expect(
      screen.getByText(profileMessages.deleteConfirmationError),
    ).toBeInTheDocument();
    expect(confirmationInput).toHaveAttribute("aria-invalid", "true");
  });
});
