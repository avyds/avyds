import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/messages";
import { profileMessages } from "@/lib/profile-messages";
import { ForgotPasswordForm } from "./forgot-password-form";

const mocks = vi.hoisted(() => ({
  forgotPassword: vi.fn(),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: ReactNode;
  }) => <a href={href}>{children}</a>,
}));

vi.mock("@/lib/profile-api", () => ({
  forgotPassword: mocks.forgotPassword,
}));

beforeEach(() => {
  mocks.forgotPassword.mockReset();
  mocks.forgotPassword.mockResolvedValue(undefined);
});

describe("ForgotPasswordForm", () => {
  it("moves focus to the email field on an empty submit", async () => {
    const user = userEvent.setup();

    render(<ForgotPasswordForm />);

    await user.click(
      screen.getByRole("button", { name: profileMessages.forgotSubmit }),
    );

    expect(screen.getByLabelText(messages.email)).toHaveFocus();
    expect(mocks.forgotPassword).not.toHaveBeenCalled();
  });

  it("keeps the email error while the value is still invalid", async () => {
    const user = userEvent.setup();

    render(<ForgotPasswordForm />);

    await user.click(
      screen.getByRole("button", { name: profileMessages.forgotSubmit }),
    );
    await user.type(screen.getByLabelText(messages.email), "u");

    expect(screen.getByText(messages.emailInvalid)).toBeInTheDocument();
    expect(screen.getByLabelText(messages.email)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});
