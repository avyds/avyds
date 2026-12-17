import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { statusBadgeClasses } from "@/components/ui/status-badge";
import type { JobListItem } from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { RecentJobs } from "./recent-jobs";

const job: JobListItem = {
  id: "job-1",
  status: "QUEUED",
  symbol: "BTCUSDT",
  timeframe: "4h",
  strategy: "technicalview_no_ai",
  createdAt: "2026-11-14T10:00:00.000Z",
  finishedAt: null,
  errorCode: null,
};

describe("RecentJobs", () => {
  it("shows the empty state and a link to create a forecast", () => {
    render(<RecentJobs jobs={[]} />);

    expect(screen.getByText(messages.noJobsYet)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: messages.newForecast }),
    ).toHaveAttribute("href", "/forecast/new");
  });

  it("renders a semantic table with job details and a view link", () => {
    render(<RecentJobs jobs={[job]} />);

    const table = screen.getByRole("table", {
      name: messages.recentJobsCaption,
    });

    expect(table).toBeInTheDocument();

    const region = screen.getByRole("region", {
      name: messages.recentJobsTableLabel,
    });

    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toContainElement(table);
    expect(
      screen.getByRole("columnheader", { name: messages.jobSymbol }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: messages.jobTimeframe }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: messages.forecastStrategy }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: messages.jobStatus }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", { name: messages.jobCreatedAt }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("BTCUSDT").length).toBeGreaterThan(0);
    expect(screen.getAllByText("4h").length).toBeGreaterThan(0);
    expect(screen.getAllByText(messages.jobStatusQueued).length).toBeGreaterThan(0);
    expect(
      document.querySelector(`time[datetime="${job.createdAt}"]`),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: messages.viewJob })[0],
    ).toHaveAttribute("href", "/forecast/job-1");
  });

  it("renders job statuses through the shared status badge tone map", () => {
    render(<RecentJobs jobs={[{ ...job, status: "EXPIRED" }]} />);

    const badge = screen
      .getAllByText(messages.jobStatusExpired)[0]
      .closest("[data-tone]");

    expect(badge).toHaveAttribute("data-tone", "error");
    expect(badge?.className).toBe(statusBadgeClasses("EXPIRED"));
  });

  it("uses a dash when the symbol or timeframe is missing", () => {
    render(
      <RecentJobs jobs={[{ ...job, symbol: null, timeframe: null }]} />,
    );

    expect(screen.getAllByText(messages.notAvailable)).toHaveLength(4);
  });
});
