import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/lib/messages";
import NotFound from "./not-found";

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

describe("NotFound", () => {
  it("keeps the main landmark without an explicit role", () => {
    render(<NotFound />);

    const main = screen.getByRole("main", { name: messages.pageNotFound });

    expect(main).not.toHaveAttribute("role");
    expect(main).toHaveAttribute("id", "main-content");
  });

  it("scopes the alert role to the short description", () => {
    render(<NotFound />);

    const alerts = screen.queryAllByRole("alert");

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent(messages.pageNotFoundDescription);
    expect(alerts[0]).not.toBe(screen.getByRole("main"));
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: messages.pageNotFound,
      }),
    ).toBeInTheDocument();
  });
});
