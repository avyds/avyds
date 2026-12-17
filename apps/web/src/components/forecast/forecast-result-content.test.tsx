import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import type {
  ForecastJob,
  ForecastJobResponse,
  ForecastResult,
  JobStatus,
} from "@/lib/contracts";
import {
  JOB_RESULT_BACKOFF_FACTOR,
  JOB_RESULT_INITIAL_DELAY_MS,
  JOB_RESULT_MAX_CONSECUTIVE_ERRORS,
  JOB_RESULT_MAX_DELAY_MS,
  JOB_RESULT_MAX_WAIT_MS,
} from "@/hooks/use-job-result";
import { messages } from "@/lib/messages";
import { ForecastResultContent } from "./forecast-result-content";
import resultFixture from "../../../../../contracts/v1/fixtures/forecast-result.valid.json";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();

  return {
    ...actual,
    apiFetch: mocks.apiFetch,
  };
});

vi.mock("@/components/charts/price-chart", () => ({
  PriceChart: () => <div data-testid="price-chart" />,
}));

const doneResult = resultFixture as ForecastResult;

function makeJob(
  status: JobStatus,
  overrides: Partial<ForecastJob> = {},
): ForecastJob {
  return {
    id: "job-1",
    status,
    request: {
      market: "crypto",
      symbol: "BTCUSDT",
      timeframe: "4h",
      analysis: ["technical"],
      method: ["ml"],
      candles: 500,
      session: "utc",
    },
    createdAt: "2026-11-15T10:00:00.000Z",
    startedAt: null,
    finishedAt: null,
    error: null,
    ...overrides,
  };
}

function makeResponse(
  status: JobStatus,
  result: ForecastResult | null = null,
  error: ForecastJob["error"] = null,
): ForecastJobResponse {
  return {
    job: makeJob(status, { error }),
    result: status === "DONE" ? result : null,
  };
}

async function flushPromises(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function advancePolling(totalMs: number): Promise<void> {
  let remaining = totalMs;

  while (remaining > 0) {
    const step = Math.min(JOB_RESULT_MAX_DELAY_MS, remaining);

    await advance(step);
    remaining -= step;
  }
}

async function exhaustTransientErrors(): Promise<void> {
  let delay = JOB_RESULT_INITIAL_DELAY_MS;

  for (let call = 1; call < JOB_RESULT_MAX_CONSECUTIVE_ERRORS; call += 1) {
    await advance(delay);
    delay = Math.min(
      Math.round(delay * JOB_RESULT_BACKOFF_FACTOR),
      JOB_RESULT_MAX_DELAY_MS,
    );
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.apiFetch.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ForecastResultContent", () => {
  it("shows the initial loading state with the page header and links", () => {
    mocks.apiFetch.mockReturnValue(new Promise(() => {}));

    render(<ForecastResultContent jobId="job-1" />);

    expect(
      screen.getByRole("heading", { name: messages.forecastResult }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(messages.loading);
    expect(
      screen.getByRole("link", { name: messages.forecastResultBackToDashboard }),
    ).toHaveAttribute("href", "/dashboard");
    expect(
      screen.getByRole("link", { name: messages.newForecast }),
    ).toHaveAttribute("href", "/forecast/new");
  });

  it.each([
    ["QUEUED", messages.forecastResultQueued, messages.jobStatusQueued],
    ["RUNNING", messages.forecastResultRunning, messages.jobStatusRunning],
  ] as const)(
    "shows the %s progress message and status badge",
    async (status, progressMessage, badgeMessage) => {
      mocks.apiFetch.mockResolvedValue(makeResponse(status));

      render(<ForecastResultContent jobId="job-1" />);
      await flushPromises();

      expect(screen.getByRole("status")).toHaveTextContent(progressMessage);
      expect(screen.getByText(badgeMessage)).toBeInTheDocument();
      expect(screen.getByText("BTCUSDT")).toBeInTheDocument();
      expect(screen.getByText("4h")).toBeInTheDocument();
      expect(
        document.querySelector('time[datetime="2026-11-15T10:00:00.000Z"]'),
      ).toBeInTheDocument();
    },
  );

  it("renders the full DONE result and raw JSON details", async () => {
    mocks.apiFetch.mockResolvedValue(makeResponse("DONE", doneResult));

    render(<ForecastResultContent jobId="job-1" />);
    await flushPromises();

    expect(screen.getByText(messages.jobStatusDone)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: messages.forecastPriceTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: messages.forecastModelsCaption }),
    ).toBeInTheDocument();

    const modelsRegion = screen.getByRole("region", {
      name: messages.forecastModelsTableLabel,
    });

    expect(modelsRegion).toHaveAttribute("tabindex", "0");
    expect(
      screen.getByText(messages.forecastWarningDataSourceUnknown),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastResultRawJson),
    ).toBeInTheDocument();

    const rawRegion = screen.getByRole("region", {
      name: messages.forecastResultRawJson,
    });

    expect(rawRegion).toHaveAttribute("tabindex", "0");

    await advance(20_000);

    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });

  it("shows the missing-result defensive state with retry", async () => {
    mocks.apiFetch.mockResolvedValue(makeResponse("DONE", null));

    render(<ForecastResultContent jobId="job-1" />);
    await flushPromises();

    expect(
      screen.getByText(messages.forecastResultMissingResult),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: messages.retry }),
    ).toBeInTheDocument();
  });

  it("shows the FAILED message and error code without polling", async () => {
    mocks.apiFetch.mockResolvedValue(
      makeResponse("FAILED", null, {
        code: "DATA_UNAVAILABLE",
        message: "raw backend message",
        retryable: true,
      }),
    );

    render(<ForecastResultContent jobId="job-1" />);
    await flushPromises();

    expect(
      screen.getByText(messages.forecastResultFailed),
    ).toBeInTheDocument();
    expect(screen.getByText("DATA_UNAVAILABLE").tagName).toBe("CODE");
    expect(screen.queryByText("raw backend message")).not.toBeInTheDocument();

    await advance(20_000);

    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });

  it("shows the EXPIRED message and a new forecast link without polling", async () => {
    mocks.apiFetch.mockResolvedValue(makeResponse("EXPIRED"));

    render(<ForecastResultContent jobId="job-1" />);
    await flushPromises();

    expect(
      screen.getByText(messages.forecastResultExpired),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: messages.newForecast })[0],
    ).toHaveAttribute("href", "/forecast/new");

    await advance(20_000);

    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });

  it("shows the 404 state with a dashboard link and no polling", async () => {
    mocks.apiFetch.mockRejectedValue(
      new ApiError(404, "NOT_FOUND", "job not found"),
    );

    render(<ForecastResultContent jobId="missing-job" />);
    await flushPromises();

    expect(
      screen.getByText(messages.forecastResultNotFound),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", {
        name: messages.forecastResultBackToDashboard,
      })[0],
    ).toHaveAttribute("href", "/dashboard");
    expect(
      screen.queryByRole("button", { name: messages.retry }),
    ).not.toBeInTheDocument();

    await advance(20_000);

    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
  });

  it("retries a transient network error automatically and then renders the result", async () => {
    mocks.apiFetch
      .mockRejectedValueOnce(
        new ApiError(0, "NETWORK_ERROR", "raw network message"),
      )
      .mockResolvedValueOnce(makeResponse("DONE", doneResult));

    render(<ForecastResultContent jobId="job-1" />);
    await flushPromises();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);

    await advance(JOB_RESULT_INITIAL_DELAY_MS);
    await flushPromises();

    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole("heading", { name: messages.forecastPriceTitle }),
    ).toBeInTheDocument();
  });

  it("shows a load error after repeated transient failures and refetches after retry", async () => {
    mocks.apiFetch.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "raw network message"),
    );

    render(<ForecastResultContent jobId="job-1" />);
    await flushPromises();

    await exhaustTransientErrors();

    const alert = screen.getByRole("alert");

    expect(alert).toHaveTextContent(messages.forecastResultLoadError);
    expect(alert).not.toHaveTextContent("raw network message");

    mocks.apiFetch.mockResolvedValue(makeResponse("DONE", doneResult));

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: messages.retry }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    await flushPromises();

    expect(mocks.apiFetch).toHaveBeenCalledTimes(
      JOB_RESULT_MAX_CONSECUTIVE_ERRORS + 1,
    );
    expect(
      screen.getByRole("heading", { name: messages.forecastPriceTitle }),
    ).toBeInTheDocument();
  });

  it("shows a non-destructive still-running state at the safety cap and keeps retry working", async () => {
    mocks.apiFetch.mockResolvedValue(makeResponse("RUNNING"));

    render(<ForecastResultContent jobId="job-1" />);
    await flushPromises();

    await advancePolling(JOB_RESULT_MAX_WAIT_MS);

    expect(
      screen.getByText(messages.forecastResultStillRunning),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(messages.forecastResultTimeout),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    const retryButton = screen.getByRole("button", { name: messages.retry });

    expect(retryButton).toBeEnabled();

    mocks.apiFetch.mockResolvedValue(makeResponse("DONE", doneResult));

    await act(async () => {
      fireEvent.click(retryButton);
      await Promise.resolve();
      await Promise.resolve();
    });
    await flushPromises();

    expect(
      screen.getByRole("heading", { name: messages.forecastPriceTitle }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(messages.forecastResultStillRunning),
    ).not.toBeInTheDocument();
  });

  it("disables the retry button and marks it busy while retrying", async () => {
    mocks.apiFetch
      .mockRejectedValueOnce(new ApiError(400, "BAD_REQUEST", "bad request"))
      .mockReturnValueOnce(new Promise(() => {}));

    render(<ForecastResultContent jobId="job-1" />);
    await flushPromises();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: messages.retry }),
      );
      await Promise.resolve();
    });

    const retryButton = screen.getByRole("button", {
      name: messages.forecastResultRetrying,
    });

    expect(retryButton).toBeDisabled();
    expect(retryButton).toHaveAttribute("aria-busy", "true");
  });
});
