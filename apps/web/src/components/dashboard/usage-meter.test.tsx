import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { UsageSummary } from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { UsageMeter } from "./usage-meter";

const usage: UsageSummary = {
  planId: "free",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  daily: { used: 2, limit: 5, resetsAt: "2026-11-15T00:00:00.000Z" },
  monthly: { used: 8, limit: 20 },
  concurrent: { used: 1, limit: 2 },
  maxCandles: 1000,
};

describe("UsageMeter", () => {
  it("renders the plan, usage values, max candles, and period", () => {
    render(<UsageMeter usage={usage} />);

    expect(screen.getByText(messages.planFree)).toBeInTheDocument();
    expect(
      screen.getByText(usage.maxCandles.toLocaleString("fa-IR")),
    ).toBeInTheDocument();
    expect(
      document.querySelector(`time[datetime="${usage.periodStart}"]`),
    ).toBeInTheDocument();
    expect(
      document.querySelector(`time[datetime="${usage.periodEnd}"]`),
    ).toBeInTheDocument();
    expect(
      document.querySelector(`time[datetime="${usage.daily.resetsAt}"]`),
    ).toBeInTheDocument();

    const dailyBar = screen.getByRole("progressbar", {
      name: messages.dailyUsage,
    });
    const monthlyBar = screen.getByRole("progressbar", {
      name: messages.monthlyUsage,
    });
    const concurrentBar = screen.getByRole("progressbar", {
      name: messages.concurrentUsage,
    });

    expect(dailyBar).toHaveAttribute("aria-valuemin", "0");
    expect(dailyBar).toHaveAttribute("aria-valuenow", "2");
    expect(dailyBar).toHaveAttribute("aria-valuemax", "5");
    expect(monthlyBar).toHaveAttribute("aria-valuenow", "8");
    expect(monthlyBar).toHaveAttribute("aria-valuemax", "20");
    expect(concurrentBar).toHaveAttribute("aria-valuenow", "1");
    expect(concurrentBar).toHaveAttribute("aria-valuemax", "2");
  });

  it("shows the pro plan label and falls back to the raw id for other plans", () => {
    const { rerender } = render(
      <UsageMeter usage={{ ...usage, planId: "pro" }} />,
    );

    expect(screen.getByText(messages.planPro)).toBeInTheDocument();

    rerender(<UsageMeter usage={{ ...usage, planId: "enterprise" }} />);

    expect(screen.getByText("enterprise")).toBeInTheDocument();
  });

  it("does not divide by zero when a limit is zero", () => {
    render(
      <UsageMeter
        usage={{
          ...usage,
          daily: { used: 0, limit: 0, resetsAt: usage.daily.resetsAt },
          monthly: { used: 0, limit: 0 },
        }}
      />,
    );

    const dailyBar = screen.getByRole("progressbar", {
      name: messages.dailyUsage,
    });

    expect(dailyBar).toHaveAttribute("aria-valuemax", "0");
    expect(dailyBar).toHaveAttribute("aria-valuenow", "0");
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });
});
