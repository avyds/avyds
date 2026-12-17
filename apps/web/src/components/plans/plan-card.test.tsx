import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { formatNumber } from "@/lib/format";
import { messages } from "@/lib/messages";
import type { PlanSummary } from "@/lib/contracts";
import { PlanCard } from "./plan-card";

const freePlan: PlanSummary = {
  id: "free",
  name: "Free",
  monthlyJobQuota: 20,
  dailyJobQuota: 5,
  maxCandles: 1000,
  maxConcurrentJobs: 2,
  allowedAnalyses: ["technical", "fundamental", "candle", "indicator"],
  allowedMethods: ["ml", "dl"],
  priceToman: 0,
  currency: "IRT",
};

const proPlan: PlanSummary = {
  id: "pro",
  name: "Pro",
  monthlyJobQuota: 500,
  dailyJobQuota: 50,
  maxCandles: 5000,
  maxConcurrentJobs: 5,
  allowedAnalyses: ["technical", "indicator"],
  allowedMethods: ["ml", "dl"],
  priceToman: 190000,
  currency: "IRT",
};

function expectNoDanglingDescribedBy() {
  document.querySelectorAll("[aria-describedby]").forEach((element) => {
    const ids = (element.getAttribute("aria-describedby") ?? "")
      .split(/\s+/)
      .filter(Boolean);

    for (const id of ids) {
      expect(document.getElementById(id)).not.toBeNull();
    }
  });
}

function renderCard(
  overrides: Partial<ComponentProps<typeof PlanCard>> = {},
) {
  const onActivate = vi.fn();

  render(
    <PlanCard
      plan={freePlan}
      isCurrent={false}
      isActivating={false}
      onActivate={onActivate}
      {...overrides}
    />,
  );

  return { onActivate };
}

describe("PlanCard", () => {
  it("renders the plan name, price, quotas, and allowed chips", () => {
    renderCard();

    expect(
      screen.getByRole("heading", { name: messages.planFree }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.plansFreePrice, { selector: "p" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        messages.plansMonthlyQuota(formatNumber(freePlan.monthlyJobQuota)),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        messages.plansDailyQuota(formatNumber(freePlan.dailyJobQuota)),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        messages.plansMaxCandlesQuota(formatNumber(freePlan.maxCandles)),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        messages.plansConcurrentQuota(
          formatNumber(freePlan.maxConcurrentJobs),
        ),
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastAnalysisTechnical),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastAnalysisFundamental),
    ).toBeInTheDocument();
    expect(screen.getByText(messages.forecastMethodMl)).toBeInTheDocument();
    expect(screen.getByText(messages.forecastMethodDl)).toBeInTheDocument();
  });

  it("marks the current plan with a badge, period, and disabled button", () => {
    renderCard({
      isCurrent: true,
      currentPeriodStart: "2026-11-15T00:00:00.000Z",
      currentPeriodEnd: "2026-12-15T00:00:00.000Z",
    });

    expect(
      screen.getByText(messages.plansCurrentBadge, { selector: "span" }),
    ).toBeInTheDocument();
    expect(screen.getByText(messages.plansCurrentPeriod)).toBeInTheDocument();
    expect(
      document.querySelector(
        'time[datetime="2026-11-15T00:00:00.000Z"]',
      ),
    ).toBeInTheDocument();

    const button = screen.getByRole("button", {
      name: messages.plansCurrentButton,
    });

    expect(button).toBeDisabled();
  });

  it("shows the paid plan in Toman and starts checkout from the button", async () => {
    const user = userEvent.setup();
    const { onActivate } = renderCard({ plan: proPlan });

    expect(
      screen.getByText(
        messages.plansPricePerMonth(
          formatNumber(proPlan.priceToman),
          messages.plansCurrencyToman,
        ),
      ),
    ).toBeInTheDocument();

    const button = screen.getByRole("button", {
      name: messages.plansBuyPaid,
    });

    expect(button).toBeEnabled();
    expect(screen.getByText(messages.plansPaidDescription)).toBeInTheDocument();
    expect(button).toHaveAccessibleDescription(
      messages.plansPaidDescription,
    );
    expectNoDanglingDescribedBy();

    await user.click(button);

    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenCalledWith(proPlan);
  });

  it("activates the free plan from the button callback", async () => {
    const user = userEvent.setup();
    const { onActivate } = renderCard();

    const button = screen.getByRole("button", {
      name: messages.plansActivateFree,
    });

    expect(button).not.toHaveAttribute("aria-describedby");
    expectNoDanglingDescribedBy();

    await user.click(button);

    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenCalledWith(freePlan);
  });

  it("shows a disabled busy free button while activation is pending", () => {
    renderCard({ isActivating: true });

    const button = screen.getByRole("button", {
      name: messages.plansActivating,
    });

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });
});
