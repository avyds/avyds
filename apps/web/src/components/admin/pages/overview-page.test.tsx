import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminApi } from "@/lib/admin-api";
import type {
  AdminAuditEntry,
  AdminOverview,
  CursorPage,
} from "@/lib/admin-contracts";
import { adminMessages } from "@/lib/admin-messages";
import { AdminOverviewPage } from "./overview-page";

vi.mock("@/lib/admin-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/admin-api")>();
  return {
    ...actual,
    adminApi: {
      getOverview: vi.fn(),
      listAudit: vi.fn(),
    },
  };
});

const getOverviewMock = vi.mocked(adminApi.getOverview);
const listAuditMock = vi.mocked(adminApi.listAudit);

function makeOverview(): AdminOverview {
  return {
    users: {
      total: 12,
      newLast30Days: 3,
      disabled: 1,
      unverified: 2,
      deletionRequested: 0,
    },
    subscriptions: {
      active: 5,
      expiringIn7Days: 1,
      byPlan: [{ planId: "plan-1", name: "Pro", count: 5 }],
    },
    payments: {
      paidLast30DaysToman: 100000,
      paidLast30DaysCount: 4,
      refundedLast30DaysToman: 0,
      refundedLast30DaysCount: 0,
      pendingCount: 1,
      stuckCount: 0,
    },
    jobs: {
      byStatus: { FAILED: 2 },
      last24h: 7,
    },
    queue: { jobsStreamLength: 3, dlqLength: 0 },
  };
}

function makeAuditEntry(
  overrides: Partial<AdminAuditEntry> = {},
): AdminAuditEntry {
  return {
    id: "audit-1",
    actorUserId: "admin-1",
    actorEmail: "admin@example.com",
    action: "USER_DISABLED",
    targetType: "USER",
    targetId: "user-1",
    metadata: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeAuditPage(
  items: AdminAuditEntry[],
): CursorPage<AdminAuditEntry> {
  return { items, nextCursor: null };
}

describe("AdminOverviewPage audit section", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOverviewMock.mockResolvedValue(makeOverview());
  });

  it("shows the audit error in the audit section and still renders stat cards when the audit fetch fails", async () => {
    listAuditMock.mockRejectedValue(new Error("boom"));

    render(<AdminOverviewPage />);

    expect(
      await screen.findByText(adminMessages.overviewAuditLoadError),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      adminMessages.overviewAuditLoadError,
    );
    expect(
      screen.getByRole("button", { name: adminMessages.retry }),
    ).toBeInTheDocument();
    // Stat cards from the successful overview fetch still render.
    expect(
      screen.getByText(adminMessages.overviewUsersTotal),
    ).toBeInTheDocument();
    // A failed fetch must not collapse into the genuine-empty message.
    expect(
      screen.queryByText(adminMessages.overviewNoRecentAudit),
    ).not.toBeInTheDocument();
  });

  it("shows the empty message when the audit fetch succeeds with no entries", async () => {
    listAuditMock.mockResolvedValue(makeAuditPage([]));

    render(<AdminOverviewPage />);

    expect(
      await screen.findByText(adminMessages.overviewNoRecentAudit),
    ).toBeInTheDocument();
    expect(
      screen.getByText(adminMessages.overviewUsersTotal),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(adminMessages.overviewAuditLoadError),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: adminMessages.retry }),
    ).not.toBeInTheDocument();
  });

  it("recovers the audit section on retry without reloading the overview", async () => {
    const user = userEvent.setup();
    listAuditMock
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce(makeAuditPage([makeAuditEntry()]));

    render(<AdminOverviewPage />);

    expect(
      await screen.findByText(adminMessages.overviewAuditLoadError),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: adminMessages.retry }),
    );

    expect(await screen.findByText("admin@example.com")).toBeInTheDocument();
    expect(
      screen.queryByText(adminMessages.overviewAuditLoadError),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(adminMessages.overviewNoRecentAudit),
    ).not.toBeInTheDocument();
    expect(listAuditMock).toHaveBeenCalledTimes(2);
    expect(getOverviewMock).toHaveBeenCalledTimes(1);
  });
});
