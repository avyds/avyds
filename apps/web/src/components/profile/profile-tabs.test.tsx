import type { AnchorHTMLAttributes, ReactNode, Ref } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { profileMessages } from "@/lib/profile-messages";
import {
  installHorizontalScrollLayout,
  isRectWithin,
} from "@/test/horizontal-scroll-layout";
import { ProfileTabs } from "./profile-tabs";

const navigation = vi.hoisted(() => ({ pathname: "/profile" }));

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ref,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    ref?: Ref<HTMLAnchorElement>;
  } & AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} ref={ref} {...rest}>
      {children}
    </a>
  ),
}));

describe("ProfileTabs", () => {
  afterEach(() => {
    navigation.pathname = "/profile";
  });

  it("keeps the scrollable tab strip keyboard-scrollable and named", () => {
    render(<ProfileTabs />);

    const navigationElement = screen.getByRole("navigation", {
      name: profileMessages.profileTitle,
    });

    expect(navigationElement).toHaveAttribute("tabindex", "0");
    expect(navigationElement).toHaveClass("overflow-x-auto");
  });

  it("centres the active tab inside the 375px scroll strip on mount", () => {
    navigation.pathname = "/profile/api-keys";
    installHorizontalScrollLayout({ containerWidth: 375 });

    render(<ProfileTabs />);

    const navigationElement = screen.getByRole("navigation", {
      name: profileMessages.profileTitle,
    });
    const activeTab = screen.getByRole("link", { current: "page" });

    // The last tab is clipped at 375px, so the initial correction must scroll.
    expect(navigationElement.scrollLeft).not.toBe(0);
    expect(
      isRectWithin(
        activeTab.getBoundingClientRect(),
        navigationElement.getBoundingClientRect(),
      ),
    ).toBe(true);
  });

  it("does not scroll when every tab already fits (desktop widths)", () => {
    navigation.pathname = "/profile/api-keys";
    installHorizontalScrollLayout({ containerWidth: 768 });

    render(<ProfileTabs />);

    const navigationElement = screen.getByRole("navigation", {
      name: profileMessages.profileTitle,
    });

    expect(navigationElement.scrollLeft).toBe(0);
  });
});
