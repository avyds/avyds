import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { statusBadgeClasses } from "@/components/ui/status-badge";
import type {
  MeResponse,
  SubscriptionStatus,
  SubscriptionSummary,
  UsageSummary,
} from "@/lib/contracts";
import { profileMessages } from "@/lib/profile-messages";
import { SubscriptionContent } from "./subscription-content";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  listSubscriptions: vi.fn(),
  apiFetch: vi.fn(),
}));

vi.mock("@/lib/profile-api", () => ({
  getCurrentUser: mocks.getCurrentUser,
  listSubscriptions: mocks.listSubscriptions,
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();

  return { ...actual, apiFetch: mocks.apiFetch };
});

const plan = {
  id: "pro",
  name: "Pro",
  monthlyJobQuota: 100,
  dailyJobQuota: 10,
  maxCandles: 5000,
  maxConcurrentJobs: 2,
  allowedAnalyses: ["technical" as const],
  allowedMethods: ["ml" as const],
  priceToman: 0,
  currency: "IRT",
};

function makeSubscription(
  id: string,
  status: SubscriptionStatus,
): SubscriptionSummary {
  return {
    id,
    status,
    currentPeriodStart: "2026-01-01T00:00:00.000Z",
    currentPeriodEnd: "2026-02-01T00:00:00.000Z",
    planName: "Pro",
    plan,
  };
}

const usage: UsageSummary = {
  planId: "pro",
  periodStart: "2026-01-01T00:00:00.000Z",
  periodEnd: "2026-02-01T00:00:00.000Z",
  daily: { used: 1, limit: 10, resetsAt: "2026-01-02T00:00:00.000Z" },
  monthly: { used: 1, limit: 100 },
  concurrent: { used: 0, limit: 2 },
  maxCandles: 5000,
};

beforeEach(() => {
  mocks.getCurrentUser.mockReset();
  mocks.listSubscriptions.mockReset();
  mocks.apiFetch.mockReset();

  const me: MeResponse = {
    user: {
      id: "user-1",
      email: "user@example.com",
      displayName: "کاربر",
      role: "USER",
      emailVerifiedAt: "2026-01-01T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    subscription: makeSubscription("sub-current", "EXPIRED"),
  };

  mocks.getCurrentUser.mockResolvedValue(me);
  mocks.listSubscriptions.mockResolvedValue({
    subscriptions: [
      makeSubscription("sub-current", "EXPIRED"),
      makeSubscription("sub-history", "PENDING"),
    ],
  });
  mocks.apiFetch.mockResolvedValue(usage);
});

describe("SubscriptionContent status badges", () => {
  it("exposes the subscription history table as a named keyboard-scrollable region", async () => {
    render(<SubscriptionContent />);

    const region = await screen.findByRole("region", {
      name: profileMessages.subscriptionHistoryTableLabel,
    });

    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it.each([
    ["EXPIRED", profileMessages.subscriptionStatusExpired, "error"],
    ["PENDING", profileMessages.subscriptionStatusPending, "warning"],
  ] as const)(
    "renders %s with the shared tone",
    async (status, label, tone) => {
      render(<SubscriptionContent />);

      const badges = (await screen.findAllByText(label)).map((element) =>
        element.closest("[data-tone]"),
      );

      expect(badges.length).toBeGreaterThan(0);

      for (const badge of badges) {
        expect(badge).toHaveAttribute("data-tone", tone);
        expect(badge?.className).toBe(statusBadgeClasses(status));
      }
    },
  );
});
