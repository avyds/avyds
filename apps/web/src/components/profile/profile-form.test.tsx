import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicUser } from "@/lib/contracts";
import { profileMessages } from "@/lib/profile-messages";
import { ProfileForm } from "./profile-form";

const mocks = vi.hoisted(() => ({
  user: null as PublicUser | null,
  updateUser: vi.fn(),
  updateProfile: vi.fn(),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ user: mocks.user, updateUser: mocks.updateUser }),
}));

vi.mock("@/lib/profile-api", () => ({
  updateProfile: mocks.updateProfile,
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
  mocks.updateUser.mockReset();
  mocks.updateProfile.mockReset();
  mocks.updateProfile.mockResolvedValue({ user });
});

describe("ProfileForm", () => {
  it("moves focus to the display-name field when it is invalid on submit", async () => {
    const userEventSetup = userEvent.setup();

    render(<ProfileForm />);

    const displayNameInput = screen.getByLabelText(
      profileMessages.displayName,
    );

    fireEvent.change(displayNameInput, {
      target: { value: "x".repeat(81) },
    });
    await userEventSetup.click(
      screen.getByRole("button", { name: profileMessages.profileSave }),
    );

    expect(
      screen.getByText(profileMessages.displayNameTooLong),
    ).toBeInTheDocument();
    expect(displayNameInput).toHaveFocus();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
  });

  it("validates on blur and clears the error only after a valid change", () => {
    render(<ProfileForm />);

    const displayNameInput = screen.getByLabelText(profileMessages.displayName);

    fireEvent.change(displayNameInput, {
      target: { value: "x".repeat(81) },
    });
    fireEvent.blur(displayNameInput);

    expect(
      screen.getByText(profileMessages.displayNameTooLong),
    ).toBeInTheDocument();

    fireEvent.change(displayNameInput, { target: { value: "Short name" } });

    expect(
      screen.queryByText(profileMessages.displayNameTooLong),
    ).not.toBeInTheDocument();
  });
});
