import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import { messages } from "@/lib/messages";
import { RegisterForm } from "./register-form";

const mocks = vi.hoisted(() => ({
  status: "unauthenticated" as "loading" | "authenticated" | "unauthenticated",
  register: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ status: mocks.status, register: mocks.register }),
}));

beforeEach(() => {
  mocks.status = "unauthenticated";
  mocks.register.mockReset();
  mocks.register.mockResolvedValue({ requiresEmailVerification: false });
  mocks.replace.mockReset();
});

describe("RegisterForm", () => {
  it("moves focus to the email field on an empty submit", async () => {
    const user = userEvent.setup();

    render(<RegisterForm />);

    await user.click(screen.getByRole("button", { name: messages.register }));

    expect(screen.getByLabelText(messages.email)).toHaveFocus();
  });

  it("associates labels, hint, and the short-password error with the inputs", async () => {
    const user = userEvent.setup();

    render(<RegisterForm />);

    const emailInput = screen.getByLabelText(messages.email);
    const passwordInput = screen.getByLabelText(messages.password);
    const hint = screen.getByText(messages.passwordHint);

    expect(emailInput).toHaveAttribute("type", "email");
    expect(emailInput).toHaveAttribute("autocomplete", "email");
    expect(passwordInput).toHaveAttribute("type", "password");
    expect(passwordInput).toHaveAttribute("autocomplete", "new-password");
    expect(passwordInput.getAttribute("aria-describedby")).toContain(hint.id);

    await user.type(emailInput, "user@example.com");
    await user.type(passwordInput, "short");
    await user.click(screen.getByRole("button", { name: messages.register }));

    const passwordError = screen.getByText(messages.passwordTooShort);
    const describedBy = passwordInput.getAttribute("aria-describedby");

    expect(passwordInput).toHaveAttribute("aria-invalid", "true");
    expect(describedBy).toContain(passwordError.id);
    expect(describedBy).toContain(hint.id);
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("shows the duplicate email message for a 409 response", async () => {
    const user = userEvent.setup();
    mocks.register.mockRejectedValue(
      new ApiError(409, "CONFLICT", "email already exists"),
    );

    render(<RegisterForm />);

    await user.type(screen.getByLabelText(messages.email), "user@example.com");
    await user.type(screen.getByLabelText(messages.password), "password123");
    await user.click(screen.getByRole("button", { name: messages.register }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      messages.duplicateEmailError,
    );
    expect(
      screen.queryByText("email already exists"),
    ).not.toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("shows the invalid request message for a 400 response", async () => {
    const user = userEvent.setup();
    mocks.register.mockRejectedValue(
      new ApiError(400, "INVALID_REQUEST", "invalid request"),
    );

    render(<RegisterForm />);

    await user.type(screen.getByLabelText(messages.email), "user@example.com");
    await user.type(screen.getByLabelText(messages.password), "password123");
    await user.click(screen.getByRole("button", { name: messages.register }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      messages.invalidRequestError,
    );
  });

  it("submits the trimmed email and redirects to the dashboard", async () => {
    const user = userEvent.setup();

    render(<RegisterForm />);

    await user.type(
      screen.getByLabelText(messages.email),
      "  user@example.com  ",
    );
    await user.type(screen.getByLabelText(messages.password), "password123");
    await user.click(screen.getByRole("button", { name: messages.register }));

    await waitFor(() => {
      expect(mocks.register).toHaveBeenCalledWith(
        "user@example.com",
        "password123",
      );
    });
    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("redirects to the verify-email notice when no session is issued", async () => {
    const user = userEvent.setup();
    mocks.register.mockResolvedValue({ requiresEmailVerification: true });

    render(<RegisterForm />);

    await user.type(
      screen.getByLabelText(messages.email),
      "  user@example.com  ",
    );
    await user.type(screen.getByLabelText(messages.password), "password123");
    await user.click(screen.getByRole("button", { name: messages.register }));

    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith(
        "/verify-email?sent=1&email=user%40example.com",
      );
    });
    expect(mocks.replace).not.toHaveBeenCalledWith("/dashboard");
  });

  it("redirects an already authenticated user and hides the form", async () => {
    mocks.status = "authenticated";

    render(<RegisterForm />);

    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
    });
    expect(screen.queryByLabelText(messages.email)).not.toBeInTheDocument();
  });
});
