import type { AnchorHTMLAttributes, ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { profileMessages } from "@/lib/profile-messages";
import { ProfileTabs } from "./profile-tabs";

vi.mock("next/navigation", () => ({
  usePathname: () => "/profile",
}));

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

describe("ProfileTabs", () => {
  it("keeps the scrollable tab strip keyboard-scrollable and named", () => {
    render(<ProfileTabs />);

    const navigation = screen.getByRole("navigation", {
      name: profileMessages.profileTitle,
    });

    expect(navigation).toHaveAttribute("tabindex", "0");
    expect(navigation).toHaveClass("overflow-x-auto");
  });
});
