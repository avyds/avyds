import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Alert } from "./alert";

describe("Alert", () => {
  it("renders an error alert with role=alert by default", () => {
    render(<Alert>خطایی رخ داد</Alert>);

    const alert = screen.getByRole("alert");

    expect(alert).toHaveTextContent("خطایی رخ داد");
    expect(alert).toHaveClass("border-danger-200", "bg-danger-50", "text-danger-800");
    expect(alert).toHaveClass("rounded-xl");
  });

  it.each([
    ["warning", "border-warning-200", "bg-warning-50"],
    ["info", "border-info-200", "bg-info-50"],
    ["success", "border-success-200", "bg-success-50"],
  ] as const)("renders the %s tone", (tone, borderClass, backgroundClass) => {
    render(<Alert tone={tone}>پیام</Alert>);

    const alert = screen.getByRole("alert");

    expect(alert).toHaveClass(borderClass, backgroundClass);
  });

  it("renders a trailing action next to the message", () => {
    render(
      <Alert action={<button type="button">تلاش دوباره</button>}>
        بارگذاری ناموفق بود
      </Alert>,
    );

    const alert = screen.getByRole("alert");

    expect(alert).toHaveClass("flex-col", "sm:flex-row");
    expect(
      screen.getByRole("button", { name: "تلاش دوباره" }),
    ).toBeInTheDocument();
  });

  it("supports the status role and compact size for informational notes", () => {
    render(
      <Alert tone="success" role="status" size="xs">
        ذخیره شد
      </Alert>,
    );

    const status = screen.getByRole("status");

    expect(status).toHaveClass("text-xs", "leading-6");
    expect(status).toHaveTextContent("ذخیره شد");
  });
});
