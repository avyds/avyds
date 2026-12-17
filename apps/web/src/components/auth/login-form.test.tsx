import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import { messages } from "@/lib/messages";
import { LoginForm } from "./login-form";

const mocks = vi.hoisted(() => ({
  status: "unauthenticated" as "loading" | "authenticated" | "unauthenticated",
  login: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ status: mocks.status, login: mocks.login }),
}));

beforeEach(() => {
  mocks.status = "unauthenticated";
  mocks.login.mockReset();
  mocks.login.mockResolvedValue(undefined);
  mocks.replace.mockReset();
});

describe("LoginForm", () => {
  it("renders loading while the session is being restored", () => {
    mocks.status = "loading";

    render(<LoginForm />);

    expect(screen.getByRole("status")).toHaveTextContent(messages.loading);
    expect(screen.queryByLabelText(messages.email)).not.toBeInTheDocument();
  });

  it("shows validation errors and does not call login when the fields are empty", async () => {
    const user = userEvent.setup();

    render(<LoginForm />);

    await user.click(screen.getByRole("button", { name: messages.login }));

    const emailInput = screen.getByLabelText(messages.email);
    const emailError = screen.getByText(messages.emailRequired);

    expect(screen.getByText(messages.passwordRequired)).toBeInTheDocument();
    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(emailInput.getAttribute("aria-describedby")).toContain(emailError.id);
    expect(mocks.login).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("shows an error for an invalid email and does not call login", async () => {
    const user = userEvent.setup();

    render(<LoginForm />);

    await user.type(screen.getByLabelText(messages.email), "not-an-email");
    await user.type(screen.getByLabelText(messages.password), "password123");
    await user.click(screen.getByRole("button", { name: messages.login }));

    expect(screen.getByText(messages.emailInvalid)).toBeInTheDocument();
    expect(mocks.login).not.toHaveBeenCalled();
  });

  it("moves focus to the email field on an empty submit", async () => {
    const user = userEvent.setup();

    render(<LoginForm />);

    await user.click(screen.getByRole("button", { name: messages.login }));

    expect(screen.getByLabelText(messages.email)).toHaveFocus();
  });

  it("keeps the error while the edited value is still invalid and clears it after revalidation", async () => {
    const user = userEvent.setup();

    render(<LoginForm />);

    await user.click(screen.getByRole("button", { name: messages.login }));

    const emailInput = screen.getByLabelText(messages.email);

    await user.type(emailInput, "u");

    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(messages.emailInvalid)).toBeInTheDocument();
    expect(screen.getByText(messages.passwordRequired)).toBeInTheDocument();

    await user.type(emailInput, "ser@example.com");

    expect(screen.queryByText(messages.emailInvalid)).not.toBeInTheDocument();
    expect(emailInput).not.toHaveAttribute("aria-invalid");
  });

  it("submits the trimmed email and untrimmed password, then redirects to the dashboard", async () => {
    const user = userEvent.setup();

    render(<LoginForm />);

    await user.type(
      screen.getByLabelText(messages.email),
      "  user@example.com  ",
    );
    await user.type(
      screen.getByLabelText(messages.password),
      "  secret123  ",
    );
    await user.click(screen.getByRole("button", { name: messages.login }));

    await waitFor(() => {
      expect(mocks.login).toHaveBeenCalledWith(
        "user@example.com",
        "  secret123  ",
      );
    });
    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("shows the invalid credentials message for a 401 response", async () => {
    const user = userEvent.setup();
    mocks.login.mockRejectedValue(
      new ApiError(401, "UNAUTHORIZED", "invalid email or password"),
    );

    render(<LoginForm />);

    await user.type(screen.getByLabelText(messages.email), "user@example.com");
    await user.type(screen.getByLabelText(messages.password), "wrong-password");
    await user.click(screen.getByRole("button", { name: messages.login }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      messages.invalidCredentialsError,
    );
    expect(
      screen.queryByText("invalid email or password"),
    ).not.toBeInTheDocument();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("shows the invalid request message for a 400 response", async () => {
    const user = userEvent.setup();
    mocks.login.mockRejectedValue(
      new ApiError(400, "INVALID_REQUEST", "invalid request"),
    );

    render(<LoginForm />);

    await user.type(screen.getByLabelText(messages.email), "user@example.com");
    await user.type(screen.getByLabelText(messages.password), "password123");
    await user.click(screen.getByRole("button", { name: messages.login }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      messages.invalidRequestError,
    );
  });

  it("shows the network message when the request cannot reach the server", async () => {
    const user = userEvent.setup();
    mocks.login.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "network request failed"),
    );

    render(<LoginForm />);

    await user.type(screen.getByLabelText(messages.email), "user@example.com");
    await user.type(screen.getByLabelText(messages.password), "password123");
    await user.click(screen.getByRole("button", { name: messages.login }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      messages.networkError,
    );
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("disables submit and ignores a second click while login is pending", async () => {
    const user = userEvent.setup();
    let resolveLogin: (() => void) | undefined;

    mocks.login.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveLogin = resolve;
        }),
    );

    render(<LoginForm />);

    await user.type(screen.getByLabelText(messages.email), "user@example.com");
    await user.type(screen.getByLabelText(messages.password), "password123");
    await user.dblClick(screen.getByRole("button", { name: messages.login }));

    expect(mocks.login).toHaveBeenCalledTimes(1);

    const pendingButton = screen.getByRole("button", {
      name: messages.loggingIn,
    });

    expect(pendingButton).toBeDisabled();
    expect(pendingButton).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      resolveLogin?.();
    });

    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
    });
  });

  it("redirects an already authenticated user and hides the form", async () => {
    mocks.status = "authenticated";

    render(<LoginForm />);

    await waitFor(() => {
      expect(mocks.replace).toHaveBeenCalledWith("/dashboard");
    });
    expect(screen.queryByLabelText(messages.email)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: messages.login }),
    ).not.toBeInTheDocument();
  });
});
