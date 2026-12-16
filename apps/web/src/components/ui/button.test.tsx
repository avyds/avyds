import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";

describe("Button", () => {
  it("renders the primary variant with the shared 44px interactive height by default", () => {
    render(<Button>ارسال</Button>);

    const button = screen.getByRole("button", { name: "ارسال" });

    expect(button).toHaveAttribute("type", "button");
    expect(button).toHaveClass("min-h-11", "rounded-xl", "bg-ink");
    expect(button).toHaveClass("focus-visible:outline-2");
    expect(button).toHaveClass("disabled:cursor-not-allowed", "disabled:opacity-60");
  });

  it.each([
    ["secondary", "border-line-strong"],
    ["danger", "bg-danger-700"],
    ["ghost", "bg-transparent"],
  ] as const)("renders the %s variant", (variant, expectedClass) => {
    render(<Button variant={variant}>اقدام</Button>);

    expect(screen.getByRole("button", { name: "اقدام" })).toHaveClass(
      expectedClass,
    );
  });

  it.each([
    ["sm", "px-3.5", "text-xs"],
    ["md", "px-4", "text-sm"],
    ["lg", "px-5", "py-3"],
  ] as const)("renders the %s size", (size, ...expectedClasses) => {
    render(<Button size={size}>اندازه</Button>);

    const button = screen.getByRole("button", { name: "اندازه" });

    expect(button).toHaveClass("min-h-11");
    expectedClasses.forEach((className) =>
      expect(button).toHaveClass(className),
    );
  });

  it("does not fire when disabled", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(
      <Button disabled onClick={onClick}>
        غیرفعال
      </Button>,
    );

    const button = screen.getByRole("button", { name: "غیرفعال" });

    expect(button).toBeDisabled();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps caller classes and attributes", () => {
    render(
      <Button className="w-full" aria-label="ذخیره" type="submit">
        ذخیره
      </Button>,
    );

    const button = screen.getByRole("button", { name: "ذخیره" });

    expect(button).toHaveClass("w-full");
    expect(button).toHaveAttribute("type", "submit");
  });
});
