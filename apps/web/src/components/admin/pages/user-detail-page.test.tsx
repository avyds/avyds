import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { statusBadgeClasses } from "@/components/ui/status-badge";
import { adminApi } from "@/lib/admin-api";
import type {
  AdminJob,
  AdminPayment,
  AdminSubscription,
  AdminUserDetailResponse,
} from "@/lib/admin-contracts";
import { adminMessages } from "@/lib/admin-messages";
import type { PaymentStatus, SubscriptionStatus } from "@/lib/contracts";
import {
  installHorizontalScrollLayout,
  isRectWithin,
} from "@/test/horizontal-scroll-layout";
import { AdminUserDetailPage } from "./user-detail-page";

vi.mock("@/lib/admin-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/admin-api")>();
  return {
    ...actual,
    adminApi: {
      getUser: vi.fn(),
      listPlans: vi.fn(),
      listUserSubscriptions: vi.fn(),
      listUserAudit: vi.fn(),
      listUserPayments: vi.fn(),
      listUserJobs: vi.fn(),
    },
  };
});

const getUserMock = vi.mocked(adminApi.getUser);
const listPlansMock = vi.mocked(adminApi.listPlans);
const listUserSubscriptionsMock = vi.mocked(adminApi.listUserSubscriptions);
const listUserAuditMock = vi.mocked(adminApi.listUserAudit);
const listUserPaymentsMock = vi.mocked(adminApi.listUserPayments);
const listUserJobsMock = vi.mocked(adminApi.listUserJobs);

function makePayment(
  id: string,
  status: PaymentStatus,
): AdminPayment {
  return {
    id,
    userId: "user-1",
    planId: "pro",
    planName: "Pro",
    subscriptionId: null,
    provider: "zarinpal",
    refId: null,
    amountToman: 100000,
    currency: "IRT",
    status,
    paidAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeJob(id: string, status: AdminJob["status"]): AdminJob {
  return {
    id,
    userId: "user-1",
    status,
    symbol: "BTCUSDT",
    timeframe: "4h",
    errorCode: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    finishedAt: null,
  };
}

function makeSubscription(
  id: string,
  status: SubscriptionStatus,
): AdminSubscription {
  return {
    id,
    userId: "user-1",
    planId: "pro",
    planName: "Pro",
    status,
    currentPeriodStart: "2026-01-01T00:00:00.000Z",
    currentPeriodEnd: "2026-02-01T00:00:00.000Z",
  };
}

function makeUserDetail(): AdminUserDetailResponse {
  return {
    user: {
      id: "user-1",
      email: "user@example.com",
      displayName: "Test User",
      role: "USER",
      emailVerifiedAt: "2026-01-01T00:00:00.000Z",
      createdAt: "2026-01-01T00:00:00.000Z",
      disabledAt: null,
      deletionRequestedAt: null,
      lastLoginAt: null,
    },
    subscription: null,
    counts: { payments: 0, jobs: 0, apiKeys: 0, sessions: 0 },
    recentPayments: [],
    recentJobs: [],
  };
}

function renderPage() {
  render(<AdminUserDetailPage userId="user-1" />);
}

describe("AdminUserDetailPage tabs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.documentElement.dir = "rtl";
    getUserMock.mockResolvedValue(makeUserDetail());
    listPlansMock.mockResolvedValue({ plans: [] });
    listUserSubscriptionsMock.mockResolvedValue({
      subscriptions: [
        makeSubscription("sub-1", "EXPIRED"),
        makeSubscription("sub-2", "PENDING"),
      ],
    });
    listUserAuditMock.mockResolvedValue({ items: [], nextCursor: null });
    listUserPaymentsMock.mockResolvedValue({
      items: [makePayment("payment-1", "PENDING"), makePayment("payment-2", "REFUNDED")],
      nextCursor: null,
    });
    listUserJobsMock.mockResolvedValue({
      items: [makeJob("job-1", "EXPIRED")],
      nextCursor: null,
    });
  });

  afterEach(() => {
    document.documentElement.dir = "";
  });

  it("keeps only the selected tab tabbable and never points aria-controls at a missing panel", async () => {
    renderPage();

    const tabs = await screen.findAllByRole("tab");
    expect(tabs).toHaveLength(7);

    const tablist = screen.getByRole("tablist", {
      name: adminMessages.userTabsLabel,
    });

    expect(tablist).toHaveAttribute("tabindex", "0");

    const profileTab = screen.getByRole("tab", {
      name: adminMessages.userTabProfile,
    });

    expect(profileTab).toHaveAttribute("aria-selected", "true");
    expect(profileTab).toHaveAttribute("tabindex", "0");
    expect(profileTab).toHaveAttribute("aria-controls", "user-tab-profile");

    for (const tab of tabs) {
      expect(tab).toHaveClass("min-h-11");

      if (tab !== profileTab) {
        expect(tab).toHaveAttribute("aria-selected", "false");
        expect(tab).toHaveAttribute("tabindex", "-1");
      }

      const controls = tab.getAttribute("aria-controls");

      if (controls) {
        expect(document.getElementById(controls)).not.toBeNull();
      }
    }

    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveAttribute("id", "user-tab-profile");
    expect(panel).toHaveAttribute("aria-labelledby", profileTab.id);
  });

  it("moves between tabs with Left and Right arrows following the RTL direction", async () => {
    const user = userEvent.setup();
    renderPage();

    const profileTab = await screen.findByRole("tab", {
      name: adminMessages.userTabProfile,
    });
    profileTab.focus();

    // RTL: the next tab is visually to the left.
    await user.keyboard("{ArrowLeft}");

    const subscriptionTab = screen.getByRole("tab", {
      name: adminMessages.userTabSubscription,
    });
    expect(subscriptionTab).toHaveFocus();
    expect(subscriptionTab).toHaveAttribute("aria-selected", "true");
    expect(subscriptionTab).toHaveAttribute("tabindex", "0");
    expect(profileTab).toHaveAttribute("aria-selected", "false");
    expect(profileTab).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tabpanel")).toHaveAttribute(
      "id",
      "user-tab-subscription",
    );

    await user.keyboard("{ArrowRight}");

    expect(profileTab).toHaveFocus();
    expect(profileTab).toHaveAttribute("aria-selected", "true");
    expect(subscriptionTab).toHaveAttribute("aria-selected", "false");
  });

  it("jumps to the first and last tabs with Home and End and keeps the panel associated", async () => {
    const user = userEvent.setup();
    renderPage();

    const profileTab = await screen.findByRole("tab", {
      name: adminMessages.userTabProfile,
    });
    profileTab.focus();

    await user.keyboard("{End}");

    const auditTab = screen.getByRole("tab", {
      name: adminMessages.userTabAudit,
    });
    expect(auditTab).toHaveFocus();
    expect(auditTab).toHaveAttribute("aria-selected", "true");
    expect(auditTab).toHaveAttribute("tabindex", "0");
    expect(profileTab).toHaveAttribute("tabindex", "-1");

    const auditPanel = screen.getByRole("tabpanel");
    expect(auditPanel).toHaveAttribute("id", "user-tab-audit");
    expect(auditPanel).toHaveAttribute("aria-labelledby", auditTab.id);

    await user.keyboard("{Home}");

    expect(profileTab).toHaveFocus();
    expect(profileTab).toHaveAttribute("aria-selected", "true");
    expect(auditTab).toHaveAttribute("aria-selected", "false");
    expect(screen.getByRole("tabpanel")).toHaveAttribute(
      "id",
      "user-tab-profile",
    );
  });

  it("wraps around when arrowing past the ends of the tab list", async () => {
    const user = userEvent.setup();
    renderPage();

    const profileTab = await screen.findByRole("tab", {
      name: adminMessages.userTabProfile,
    });
    profileTab.focus();

    // RTL: Right goes to the previous tab, wrapping to the last one.
    await user.keyboard("{ArrowRight}");

    const auditTab = screen.getByRole("tab", {
      name: adminMessages.userTabAudit,
    });
    expect(auditTab).toHaveFocus();
    expect(auditTab).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{ArrowLeft}");

    expect(profileTab).toHaveFocus();
    expect(profileTab).toHaveAttribute("aria-selected", "true");
  });

  it("centres the selected tab inside the 375px tablist after keyboard navigation", async () => {
    const user = userEvent.setup();
    installHorizontalScrollLayout({ containerWidth: 375 });
    renderPage();

    const profileTab = await screen.findByRole("tab", {
      name: adminMessages.userTabProfile,
    });
    profileTab.focus();

    // RTL: Right wraps from the first tab to the last one (audit), which is
    // clipped outside the 375px tablist.
    await user.keyboard("{ArrowRight}");

    const tablist = screen.getByRole("tablist", {
      name: adminMessages.userTabsLabel,
    });
    const auditTab = screen.getByRole("tab", {
      name: adminMessages.userTabAudit,
    });

    expect(auditTab).toHaveAttribute("aria-selected", "true");
    expect(tablist.scrollLeft).not.toBe(0);
    expect(
      isRectWithin(
        auditTab.getBoundingClientRect(),
        tablist.getBoundingClientRect(),
      ),
    ).toBe(true);
  });

  it.each([
    [
      adminMessages.userTabPayments,
      adminMessages.paymentStatusPending,
      "PENDING",
      "warning",
    ],
    [
      adminMessages.userTabPayments,
      adminMessages.paymentStatusRefunded,
      "REFUNDED",
      "info",
    ],
    [
      adminMessages.userTabSubscription,
      adminMessages.subscriptionStatusExpired,
      "EXPIRED",
      "error",
    ],
    [
      adminMessages.userTabSubscription,
      adminMessages.subscriptionStatusPending,
      "PENDING",
      "warning",
    ],
    [
      adminMessages.userTabJobs,
      adminMessages.jobStatusExpired,
      "EXPIRED",
      "error",
    ],
  ] as const)(
    "renders %s badges with the shared status tone map",
    async (tabLabel, statusLabel, status, tone) => {
      const user = userEvent.setup();
      renderPage();
      await screen.findByRole("tab", { name: adminMessages.userTabProfile });

      await user.click(screen.getByRole("tab", { name: tabLabel }));

      const badge = (await screen.findAllByText(statusLabel))
        .map((element) => element.closest("[data-tone]"))
        .find((element): element is Element => element !== null);

      expect(badge).toBeDefined();
      expect(badge).toHaveAttribute("data-tone", tone);
      expect(badge?.className).toBe(statusBadgeClasses(status));
    },
  );
});
