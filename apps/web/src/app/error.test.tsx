import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/messages";
import ErrorPage from "./error";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
  } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const error = Object.assign(new Error("forecast failed"), {
  digest: "digest-123",
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("ErrorPage", () => {
  it("keeps the main landmark without an explicit role", () => {
    render(<ErrorPage error={error} reset={vi.fn()} />);

    const main = screen.getByRole("main", {
      name: messages.unexpectedError,
    });

    expect(main).not.toHaveAttribute("role");
    expect(main).toHaveAttribute("id", "main-content");
  });

  it("scopes the alert role to the short description", () => {
    render(<ErrorPage error={error} reset={vi.fn()} />);

    const alerts = screen.queryAllByRole("alert");

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent(messages.errorDescription);
    expect(alerts[0]).not.toBe(screen.getByRole("main"));
    expect(
      screen.getByText(`${messages.forecastResultErrorCode}: ${error.digest}`),
    ).toBeInTheDocument();
  });

  it("keeps the reset and home actions working", async () => {
    const user = userEvent.setup();
    const reset = vi.fn();

    render(<ErrorPage error={error} reset={reset} />);

    await user.click(
      screen.getByRole("button", { name: messages.retry }),
    );

    expect(reset).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("link", { name: "بازگشت به خانه" }),
    ).toHaveAttribute("href", "/");
  });
});
