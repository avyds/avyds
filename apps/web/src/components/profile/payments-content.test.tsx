import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { statusBadgeClasses } from "@/components/ui/status-badge";
import type {
  PaymentStatus,
  PaymentSummary,
  PlanSummary,
} from "@/lib/contracts";
import { profileMessages } from "@/lib/profile-messages";
import { PaymentsContent } from "./payments-content";

const mocks = vi.hoisted(() => ({
  listPayments: vi.fn(),
}));

vi.mock("@/lib/profile-api", () => ({
  listPayments: mocks.listPayments,
}));

const plan: PlanSummary = {
  id: "pro",
  name: "Pro",
  monthlyJobQuota: 100,
  dailyJobQuota: 10,
  maxCandles: 5000,
  maxConcurrentJobs: 2,
  allowedAnalyses: ["technical"],
  allowedMethods: ["ml"],
  priceToman: 0,
  currency: "IRT",
};

function makePayment(id: string, status: PaymentStatus): PaymentSummary {
  return {
    id,
    status,
    amountToman: 100000,
    currency: "IRT",
    provider: "zarinpal",
    refId: null,
    paidAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    planName: "Pro",
    subscriptionId: null,
    plan,
  };
}

beforeEach(() => {
  mocks.listPayments.mockReset();
  mocks.listPayments.mockResolvedValue({
    payments: [
      makePayment("payment-pending", "PENDING"),
      makePayment("payment-refunded", "REFUNDED"),
    ],
    nextCursor: null,
  });
});

describe("PaymentsContent status badges", () => {
  it("exposes the payments table as a named keyboard-scrollable region", async () => {
    render(<PaymentsContent />);

    const region = await screen.findByRole("region", {
      name: profileMessages.paymentsTableLabel,
    });

    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it.each([
    ["PENDING", profileMessages.paymentStatusPending, "warning"],
    ["REFUNDED", profileMessages.paymentStatusRefunded, "info"],
  ] as const)(
    "renders %s with the shared tone",
    async (status, label, tone) => {
      render(<PaymentsContent />);

      const badge = (await screen.findByText(label)).closest("[data-tone]");

      expect(badge).toHaveAttribute("data-tone", tone);
      expect(badge?.className).toBe(statusBadgeClasses(status));
    },
  );
});
