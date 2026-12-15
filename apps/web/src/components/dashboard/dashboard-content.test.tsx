import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobListItem, UsageSummary } from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { DashboardContent } from "./dashboard-content";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
  apiFetch: mocks.apiFetch,
}));

const usage: UsageSummary = {
  planId: "free",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  daily: { used: 1, limit: 5, resetsAt: "2026-11-15T00:00:00.000Z" },
  monthly: { used: 1, limit: 20 },
  concurrent: { used: 0, limit: 2 },
  maxCandles: 1000,
};

function makeJob(overrides: Partial<JobListItem> = {}): JobListItem {
  return {
    id: "job-1",
    status: "QUEUED",
    symbol: "BTCUSDT",
    timeframe: "4h",
    createdAt: "2026-11-14T10:00:00.000Z",
    finishedAt: null,
    errorCode: null,
    ...overrides,
  };
}

function mockDashboardData(
  usageValue: UsageSummary,
  jobs: JobListItem[],
): void {
  mocks.apiFetch.mockImplementation((path: string) => {
    if (path === "/me/usage") {
      return Promise.resolve(usageValue);
    }

    if (path === "/forecast?limit=20") {
      return Promise.resolve({ jobs });
    }

    return Promise.reject(new Error(`unexpected path: ${path}`));
  });
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  mocks.apiFetch.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DashboardContent", () => {
  it("shows the initial loading state", () => {
    mocks.apiFetch.mockReturnValue(new Promise(() => {}));

    render(<DashboardContent />);

    expect(screen.getByRole("status")).toHaveTextContent(messages.loading);
  });

  it("loads usage and recent jobs in parallel and renders them", async () => {
    mockDashboardData(usage, [makeJob()]);

    render(<DashboardContent />);

    expect(await screen.findByText(messages.planFree)).toBeInTheDocument();
    expect(screen.getAllByText("BTCUSDT").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { name: messages.usageTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: messages.recentJobsTitle }),
    ).toBeInTheDocument();
    expect(mocks.apiFetch).toHaveBeenCalledWith("/me/usage", {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.apiFetch).toHaveBeenCalledWith("/forecast?limit=20", {
      signal: expect.any(AbortSignal),
    });
  });

  it("shows the empty state and the new forecast link when there are no jobs", async () => {
    mockDashboardData(usage, []);

    render(<DashboardContent />);

    expect(await screen.findByText(messages.noJobsYet)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: messages.newForecast }),
    ).toHaveAttribute("href", "/forecast/new");
  });

  it("shows a Persian error and retries both endpoints", async () => {
    const user = userEvent.setup();
    mocks.apiFetch.mockRejectedValue(new Error("server exploded"));

    render(<DashboardContent />);

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent(messages.dashboardLoadError);
    expect(alert).not.toHaveTextContent("server exploded");

    mockDashboardData(usage, [makeJob({ status: "DONE" })]);

    await user.click(
      screen.getByRole("button", { name: messages.retry }),
    );

    expect(await screen.findByText(messages.planFree)).toBeInTheDocument();
    expect(screen.getAllByText(messages.jobStatusDone).length).toBeGreaterThan(0);
    expect(mocks.apiFetch).toHaveBeenCalledTimes(4);
  });

  it("disables retry and marks it busy while the retry request is pending", async () => {
    const user = userEvent.setup();
    mocks.apiFetch.mockRejectedValue(new Error("server exploded"));

    render(<DashboardContent />);

    await screen.findByRole("alert");

    mocks.apiFetch.mockImplementation(() => new Promise(() => {}));

    await user.click(
      screen.getByRole("button", { name: messages.retry }),
    );

    const retryButton = screen.getByRole("button", {
      name: messages.retry,
    });

    expect(retryButton).toBeDisabled();
    expect(retryButton).toHaveAttribute("aria-busy", "true");
  });

  it("polls both endpoints while a job is active and stops once it is terminal", async () => {
    vi.useFakeTimers();
    let forecastRequests = 0;

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/me/usage") {
        return Promise.resolve(usage);
      }

      if (path === "/forecast?limit=20") {
        forecastRequests += 1;

        return Promise.resolve({
          jobs: [
            makeJob({
              status: forecastRequests === 1 ? "QUEUED" : "DONE",
            }),
          ],
        });
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    const { unmount } = render(<DashboardContent />);

    await flushPromises();

    expect(screen.getAllByText(messages.jobStatusQueued).length).toBeGreaterThan(0);
    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    await flushPromises();

    expect(screen.getAllByText(messages.jobStatusDone).length).toBeGreaterThan(0);
    expect(mocks.apiFetch).toHaveBeenCalledTimes(4);
    expect(forecastRequests).toBe(2);

    await act(async () => {
      vi.advanceTimersByTime(9000);
    });
    await flushPromises();

    expect(mocks.apiFetch).toHaveBeenCalledTimes(4);

    unmount();
  });
});
