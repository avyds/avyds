import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import type {
  CreateForecastResponse,
  UsageSummary,
} from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { ForecastForm } from "./forecast-form";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();

  return {
    ...actual,
    apiFetch: mocks.apiFetch,
  };
});

const usage: UsageSummary = {
  planId: "free",
  periodStart: "2026-11-01T00:00:00.000Z",
  periodEnd: "2026-12-01T00:00:00.000Z",
  daily: { used: 1, limit: 5, resetsAt: "2026-11-15T00:00:00.000Z" },
  monthly: { used: 1, limit: 20 },
  concurrent: { used: 0, limit: 2 },
  maxCandles: 1000,
};

const created: CreateForecastResponse = {
  jobId: "job-1",
  status: "QUEUED",
  pollAfterMs: 1500,
};

const strategiesResponse = {
  strategies: [
    {
      id: "technicalview_no_ai",
      name: "Technical View (No AI)",
      family: "technicalview",
      description: "Rule-based technical view.",
      timeframes: ["1h", "4h", "1d"],
      defaultTimeframe: "4h",
      chartProfile: "full",
      useMl: false,
    },
    {
      id: "scalp_vwap_pullback",
      name: "Scalp — VWAP Pullback",
      family: "scalp",
      description: "Strict session-VWAP pullback.",
      timeframes: ["5m", "15m"],
      defaultTimeframe: "5m",
      chartProfile: "full",
      useMl: false,
    },
  ],
};

function forecastCalls() {
  return mocks.apiFetch.mock.calls.filter(([path]) => path === "/forecast");
}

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

async function renderLoadedForm() {
  const user = userEvent.setup();

  render(<ForecastForm />);

  await screen.findByLabelText(messages.forecastSymbol);

  return user;
}

beforeEach(() => {
  mocks.apiFetch.mockReset();
  mocks.push.mockReset();
  mocks.apiFetch.mockImplementation((path: string) => {
    if (path === "/me/usage") {
      return Promise.resolve(usage);
    }

    if (path === "/strategies") {
      return Promise.resolve(strategiesResponse);
    }

    if (path === "/forecast") {
      return Promise.resolve(created);
    }

    return Promise.reject(new Error(`unexpected path: ${path}`));
  });
});

describe("ForecastForm", () => {
  it("loads usage, applies the defaults, and shows the plan candle hint", async () => {
    render(<ForecastForm />);

    expect(
      await screen.findByText(
        messages.forecastPlanHint(usage.maxCandles, messages.planFree),
      ),
    ).toBeInTheDocument();

    const candlesInput = screen.getByLabelText(messages.forecastCandles);

    expect(screen.getByLabelText(messages.forecastMarket)).toHaveValue(
      "crypto",
    );
    expect(screen.getByLabelText(messages.forecastTimeframe)).toHaveValue(
      "4h",
    );
    expect(screen.getByLabelText(messages.forecastSession)).toHaveValue(
      "utc",
    );
    expect(screen.getByLabelText(messages.forecastSymbol)).toHaveValue(
      "BTCUSDT",
    );
    expect(candlesInput).toHaveValue(500);
    expect(candlesInput).toHaveAttribute("min", "100");
    expect(candlesInput).toHaveAttribute("max", "1000");
    expect(
      screen.getByRole("checkbox", {
        name: messages.forecastAnalysisTechnical,
      }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", {
        name: messages.forecastAnalysisIndicator,
      }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: messages.forecastMethodMl }),
    ).toBeChecked();
  });

  it("shows loading while the usage request is pending", () => {
    mocks.apiFetch.mockReturnValue(new Promise(() => {}));

    render(<ForecastForm />);

    expect(screen.getByRole("status")).toHaveTextContent(messages.loading);
  });

  it("requires a symbol", async () => {
    const user = await renderLoadedForm();

    await user.clear(screen.getByLabelText(messages.forecastSymbol));
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(
      screen.getByText(messages.forecastSymbolRequired),
    ).toBeInTheDocument();
    expect(forecastCalls()).toHaveLength(0);
  });

  it("rejects a symbol with invalid characters", async () => {
    const user = await renderLoadedForm();
    const symbolInput = screen.getByLabelText(messages.forecastSymbol);

    await user.clear(symbolInput);
    await user.type(symbolInput, "BTC$USDT");
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(
      screen.getByText(messages.forecastSymbolInvalid),
    ).toBeInTheDocument();
    expect(forecastCalls()).toHaveLength(0);
  });

  it("requires at least one analysis option", async () => {
    const user = await renderLoadedForm();

    await user.click(
      screen.getByRole("checkbox", {
        name: messages.forecastAnalysisTechnical,
      }),
    );
    await user.click(
      screen.getByRole("checkbox", {
        name: messages.forecastAnalysisIndicator,
      }),
    );
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(
      screen.getByText(messages.forecastAnalysisRequired),
    ).toBeInTheDocument();
    expect(forecastCalls()).toHaveLength(0);
  });

  it("requires at least one method option", async () => {
    const user = await renderLoadedForm();

    await user.click(
      screen.getByRole("checkbox", { name: messages.forecastMethodMl }),
    );
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(
      screen.getByText(messages.forecastMethodRequired),
    ).toBeInTheDocument();
    expect(forecastCalls()).toHaveLength(0);
  });

  it("rejects candles above the plan limit", async () => {
    const user = await renderLoadedForm();
    const candlesInput = screen.getByLabelText(messages.forecastCandles);

    await user.clear(candlesInput);
    await user.type(candlesInput, "1001");
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(
      screen.getByText(messages.forecastCandlesMax(usage.maxCandles)),
    ).toBeInTheDocument();
    expect(forecastCalls()).toHaveLength(0);
  });

  it("submits the exact payload and redirects to the created job", async () => {
    const user = await renderLoadedForm();

    await user.selectOptions(
      screen.getByLabelText(messages.forecastMarket),
      "forex",
    );
    await user.selectOptions(
      screen.getByLabelText(messages.forecastTimeframe),
      "1d",
    );

    const symbolInput = screen.getByLabelText(messages.forecastSymbol);
    await user.clear(symbolInput);
    await user.type(symbolInput, "  ethusdt  ");

    const candlesInput = screen.getByLabelText(messages.forecastCandles);
    await user.clear(candlesInput);
    await user.type(candlesInput, "300");

    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/forecast/job-1");
    });

    const calls = forecastCalls();

    expect(calls).toHaveLength(1);

    const [, init] = calls[0];

    expect(init).toMatchObject({ method: "POST" });

    const payload = JSON.parse(String(init.body)) as Record<string, unknown>;

    expect(payload).toEqual({
      market: "forex",
      symbol: "ethusdt",
      timeframe: "1d",
      session: "utc",
      analysis: ["technical", "indicator"],
      method: ["ml"],
      candles: 300,
    });
    expect(payload).not.toHaveProperty("futures");
    expect(payload).not.toHaveProperty("leverage");
  });

  it("sends the selected session and offers every API session", async () => {
    const user = await renderLoadedForm();

    const sessionSelect = screen.getByLabelText(messages.forecastSession);

    expect(
      Array.from(sessionSelect.querySelectorAll("option")).map(
        (option) => option.value,
      ),
    ).toEqual(["utc", "new_york", "japan", "california", "england", "london"]);

    await user.selectOptions(sessionSelect, "new_york");
    expect(sessionSelect).toHaveValue("new_york");

    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/forecast/job-1");
    });

    const calls = forecastCalls();

    expect(calls).toHaveLength(1);

    const payload = JSON.parse(String(calls[0][1].body)) as Record<
      string,
      unknown
    >;

    expect(payload).toMatchObject({ session: "new_york" });
  });

  it("prevents double submit and exposes the busy state", async () => {
    let resolveForecast:
      | ((value: CreateForecastResponse) => void)
      | undefined;
    const pendingForecast = new Promise<CreateForecastResponse>((resolve) => {
      resolveForecast = resolve;
    });

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/me/usage") {
        return Promise.resolve(usage);
      }

      if (path === "/forecast") {
        return pendingForecast;
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    const user = userEvent.setup();

    render(<ForecastForm />);

    await screen.findByLabelText(messages.forecastSymbol);

    await user.dblClick(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(forecastCalls()).toHaveLength(1);

    const pendingButton = screen.getByRole("button", {
      name: messages.forecastSubmitting,
    });

    expect(pendingButton).toBeDisabled();
    expect(pendingButton).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      resolveForecast?.(created);
    });

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/forecast/job-1");
    });
  });

  const errorCases = [
    {
      name: "quota exceeded",
      error: new ApiError(429, "QUOTA_EXCEEDED", "quota exceeded"),
      expected: messages.forecastQuotaExceeded,
    },
    {
      name: "concurrency limit",
      error: new ApiError(429, "CONCURRENCY_LIMIT", "concurrency limit"),
      expected: messages.forecastConcurrencyLimit,
    },
    {
      name: "plan limit",
      error: new ApiError(422, "PLAN_LIMIT", "plan limit"),
      expected: messages.forecastPlanLimit,
    },
    {
      name: "invalid request",
      error: new ApiError(400, "INVALID_REQUEST", "invalid request"),
      expected: messages.forecastCreateError,
    },
    {
      name: "unauthorized",
      error: new ApiError(401, "UNAUTHORIZED", "unauthorized"),
      expected: messages.forecastUnauthorized,
    },
    {
      name: "network",
      error: new ApiError(0, "NETWORK_ERROR", "network request failed"),
      expected: messages.forecastNetworkError,
    },
    {
      name: "timeout",
      error: new ApiError(0, "REQUEST_TIMEOUT", "request timed out"),
      expected: messages.forecastNetworkError,
    },
    {
      name: "unexpected",
      error: new ApiError(500, "INTERNAL", "internal server error"),
      expected: messages.forecastUnexpectedError,
    },
  ];

  it.each(errorCases)(
    "maps $name to a Persian message without exposing the raw error",
    async ({ error, expected }) => {
      mocks.apiFetch.mockImplementation((path: string) => {
        if (path === "/me/usage") {
          return Promise.resolve(usage);
        }

        if (path === "/forecast") {
          return Promise.reject(error);
        }

        return Promise.reject(new Error(`unexpected path: ${path}`));
      });

      const user = userEvent.setup();

      render(<ForecastForm />);

      await screen.findByLabelText(messages.forecastSymbol);
      await user.click(
        screen.getByRole("button", { name: messages.forecastSubmit }),
      );

      const alert = await screen.findByText(expected);

      expect(alert).toBeInTheDocument();
      expect(alert).not.toHaveTextContent(error.message);
      expect(mocks.push).not.toHaveBeenCalled();
    },
  );

  it("shows a usage error and retries the usage request", async () => {
    const user = userEvent.setup();
    let usageRequests = 0;

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/me/usage") {
        usageRequests += 1;

        if (usageRequests === 1) {
          return Promise.reject(new Error("usage request failed"));
        }

        return Promise.resolve(usage);
      }

      if (path === "/forecast") {
        return Promise.resolve(created);
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<ForecastForm />);

    const alert = await screen.findByText(messages.forecastUsageLoadError);

    expect(alert).toBeInTheDocument();
    expect(alert).not.toHaveTextContent("usage request failed");
    expect(
      screen.queryByLabelText(messages.forecastSymbol),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: messages.forecastUsageRetry }),
    );

    expect(
      await screen.findByLabelText(messages.forecastSymbol),
    ).toBeInTheDocument();
    expect(usageRequests).toBe(2);
    expect(
      screen.queryByText(messages.forecastUsageLoadError),
    ).not.toBeInTheDocument();
    expect(forecastCalls()).toHaveLength(0);
  });

  it("submits a catalog strategy with its default timeframe", async () => {
    const user = await renderLoadedForm();

    await user.click(
      screen.getByRole("button", { name: messages.forecastModeStrategy }),
    );

    await screen.findByLabelText(messages.forecastStrategySelect);
    expect(screen.getByLabelText(messages.forecastTimeframe)).toHaveValue(
      "4h",
    );

    await user.selectOptions(
      screen.getByLabelText(messages.forecastStrategySelect),
      "scalp_vwap_pullback",
    );
    expect(screen.getByLabelText(messages.forecastTimeframe)).toHaveValue(
      "5m",
    );

    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith("/forecast/job-1");
    });

    const calls = forecastCalls();
    expect(calls).toHaveLength(1);

    const payload = JSON.parse(String(calls[0][1].body)) as Record<
      string,
      unknown
    >;

    expect(payload).toMatchObject({
      market: "crypto",
      symbol: "BTCUSDT",
      timeframe: "5m",
      strategy: "scalp_vwap_pullback",
    });
    expect(payload.analysis).toEqual(["technical", "indicator"]);
    expect(payload.method).toEqual(["ml"]);
  });

  it("shows a strategy load error with a working retry and recovers without reload", async () => {
    const user = userEvent.setup();
    let strategyRequests = 0;

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/me/usage") {
        return Promise.resolve(usage);
      }

      if (path === "/strategies") {
        strategyRequests += 1;

        if (strategyRequests === 1) {
          return Promise.reject(new Error("strategies request failed"));
        }

        return Promise.resolve(strategiesResponse);
      }

      if (path === "/forecast") {
        return Promise.resolve(created);
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<ForecastForm />);

    await screen.findByLabelText(messages.forecastSymbol);

    const strategyToggle = screen.getByRole("button", {
      name: messages.forecastModeStrategy,
    });

    await waitFor(() => {
      expect(strategyToggle).not.toBeDisabled();
    });

    await user.click(strategyToggle);

    const alert = await screen.findByText(messages.forecastStrategyLoadError);

    expect(alert).toBeInTheDocument();
    expect(alert).not.toHaveTextContent("strategies request failed");
    expect(
      screen.queryByLabelText(messages.forecastStrategySelect),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('select[name="strategy"]'),
    ).not.toBeInTheDocument();
    expectNoDanglingDescribedBy();

    await user.click(
      screen.getByRole("button", { name: messages.forecastStrategyRetry }),
    );

    const strategySelect = await screen.findByLabelText(
      messages.forecastStrategySelect,
    );

    expect(strategySelect).toBeInTheDocument();
    expect(
      Array.from(strategySelect.querySelectorAll("option")).map(
        (option) => option.value,
      ),
    ).toEqual(["technicalview_no_ai", "scalp_vwap_pullback"]);
    expect(strategyRequests).toBe(2);
    expect(
      screen.queryByText(messages.forecastStrategyLoadError),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    ).not.toBeDisabled();
    expectNoDanglingDescribedBy();
  });

  it("marks the strategy region busy and blocks submit while a retry is pending", async () => {
    const user = userEvent.setup();
    let strategyRequests = 0;
    let resolveRetry:
      | ((value: typeof strategiesResponse) => void)
      | undefined;
    const pendingRetry = new Promise<typeof strategiesResponse>((resolve) => {
      resolveRetry = resolve;
    });

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/me/usage") {
        return Promise.resolve(usage);
      }

      if (path === "/strategies") {
        strategyRequests += 1;

        if (strategyRequests === 1) {
          return Promise.reject(new Error("strategies request failed"));
        }

        return pendingRetry;
      }

      if (path === "/forecast") {
        return Promise.resolve(created);
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<ForecastForm />);

    await screen.findByLabelText(messages.forecastSymbol);

    const strategyToggle = screen.getByRole("button", {
      name: messages.forecastModeStrategy,
    });

    await waitFor(() => {
      expect(strategyToggle).not.toBeDisabled();
    });

    await user.click(strategyToggle);
    await screen.findByText(messages.forecastStrategyLoadError);

    await user.click(
      screen.getByRole("button", { name: messages.forecastStrategyRetry }),
    );

    const loadingText = await screen.findByText(
      messages.forecastStrategyLoading,
    );

    expect(loadingText.parentElement).toHaveAttribute("aria-busy", "true");
    expect(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: messages.forecastModeStrategy }),
    ).toBeDisabled();

    await act(async () => {
      resolveRetry?.(strategiesResponse);
    });

    expect(
      await screen.findByLabelText(messages.forecastStrategySelect),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    ).not.toBeDisabled();
  });

  it("shows the localized empty message instead of an empty select when no strategies exist", async () => {
    const user = userEvent.setup();

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/me/usage") {
        return Promise.resolve(usage);
      }

      if (path === "/strategies") {
        return Promise.resolve({ strategies: [] });
      }

      if (path === "/forecast") {
        return Promise.resolve(created);
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<ForecastForm />);

    await screen.findByLabelText(messages.forecastSymbol);

    const strategyToggle = screen.getByRole("button", {
      name: messages.forecastModeStrategy,
    });

    await waitFor(() => {
      expect(strategyToggle).not.toBeDisabled();
    });

    await user.click(strategyToggle);

    expect(
      await screen.findByText(messages.forecastStrategyEmpty),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText(messages.forecastStrategySelect),
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('select[name="strategy"]'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    ).not.toBeDisabled();
    expectNoDanglingDescribedBy();
  });

  it("disables submit and the strategy toggle while strategies are loading", async () => {
    let resolveStrategies:
      | ((value: typeof strategiesResponse) => void)
      | undefined;
    const pendingStrategies = new Promise<typeof strategiesResponse>(
      (resolve) => {
        resolveStrategies = resolve;
      },
    );

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/me/usage") {
        return Promise.resolve(usage);
      }

      if (path === "/strategies") {
        return pendingStrategies;
      }

      if (path === "/forecast") {
        return Promise.resolve(created);
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<ForecastForm />);

    await screen.findByLabelText(messages.forecastSymbol);

    const submitButton = screen.getByRole("button", {
      name: messages.forecastSubmit,
    });

    expect(submitButton).toBeDisabled();
    expect(submitButton).toHaveAttribute("aria-busy", "true");
    expect(
      screen.getByRole("button", { name: messages.forecastModeStrategy }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: messages.forecastModeForecast }),
    ).not.toBeDisabled();

    fireEvent.submit(
      screen.getByLabelText(messages.forecastSymbol).closest("form") as HTMLFormElement,
    );

    expect(forecastCalls()).toHaveLength(0);

    await act(async () => {
      resolveStrategies?.(strategiesResponse);
    });

    await waitFor(() => {
      expect(submitButton).not.toBeDisabled();
    });

    expect(submitButton).toHaveAttribute("aria-busy", "false");
    expect(
      screen.getByRole("button", { name: messages.forecastModeStrategy }),
    ).not.toBeDisabled();
  });

  it("populates the strategy select and enables submit after a successful load", async () => {
    const user = await renderLoadedForm();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: messages.forecastSubmit }),
      ).not.toBeDisabled();
    });

    await user.click(
      screen.getByRole("button", { name: messages.forecastModeStrategy }),
    );

    const strategySelect = await screen.findByLabelText(
      messages.forecastStrategySelect,
    );

    expect(strategySelect).toHaveValue("technicalview_no_ai");
    expect(
      Array.from(strategySelect.querySelectorAll("option")).map(
        (option) => option.value,
      ),
    ).toEqual(["technicalview_no_ai", "scalp_vwap_pullback"]);
    expect(strategySelect).not.toHaveAttribute("aria-describedby");
    expect(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    ).not.toBeDisabled();
    expectNoDanglingDescribedBy();
  });

  it("focuses the symbol field when it is the first invalid control on submit", async () => {
    const user = await renderLoadedForm();
    const symbolInput = screen.getByLabelText(messages.forecastSymbol);

    await user.clear(symbolInput);
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(
      screen.getByText(messages.forecastSymbolRequired),
    ).toBeInTheDocument();
    expect(symbolInput).toHaveFocus();
  });

  it("keeps the error slot mounted so the first submit click after an invalid blur is not lost", async () => {
    const user = await renderLoadedForm();
    const candlesInput = screen.getByLabelText(messages.forecastCandles);
    const candlesField = candlesInput.closest("div");
    const candlesSlot = candlesField?.querySelector('[role="alert"]');

    expect(candlesSlot).not.toBeNull();
    expect(candlesSlot).toHaveTextContent("");

    await user.clear(candlesInput);
    await user.type(candlesInput, "0");
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    // A single click after the blur validation both shows the error and runs
    // the submit handler (which moves focus to the invalid control); the
    // error node was already mounted, so nothing shifted under the pointer.
    expect(candlesSlot).toHaveTextContent(messages.forecastCandlesMin);
    expect(candlesField?.querySelector('[role="alert"]')).toBe(candlesSlot);
    expect(candlesInput).toHaveFocus();
    expect(forecastCalls()).toHaveLength(0);
  });

  it("focuses the candles field when it is the first invalid control on submit", async () => {
    const user = await renderLoadedForm();
    const candlesInput = screen.getByLabelText(messages.forecastCandles);

    await user.clear(candlesInput);
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(
      screen.getByText(messages.forecastCandlesRequired),
    ).toBeInTheDocument();
    expect(candlesInput).toHaveFocus();
  });

  it("focuses the first analysis checkbox when the group is invalid", async () => {
    const user = await renderLoadedForm();
    const technical = screen.getByRole("checkbox", {
      name: messages.forecastAnalysisTechnical,
    });
    const indicator = screen.getByRole("checkbox", {
      name: messages.forecastAnalysisIndicator,
    });

    await user.click(technical);
    await user.click(indicator);
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(
      screen.getByText(messages.forecastAnalysisRequired),
    ).toBeInTheDocument();
    expect(technical).toHaveFocus();
  });

  it("validates the analysis group on blur and clears the error only after a valid change", async () => {
    const user = await renderLoadedForm();
    const technical = screen.getByRole("checkbox", {
      name: messages.forecastAnalysisTechnical,
    });
    const indicator = screen.getByRole("checkbox", {
      name: messages.forecastAnalysisIndicator,
    });

    await user.click(technical);
    await user.click(indicator);
    await user.click(screen.getByLabelText(messages.forecastSymbol));

    expect(
      screen.getByText(messages.forecastAnalysisRequired),
    ).toBeInTheDocument();

    await user.click(technical);

    expect(
      screen.queryByText(messages.forecastAnalysisRequired),
    ).not.toBeInTheDocument();
  });

  it("keeps the symbol error while editing an invalid value and clears it after revalidation", async () => {
    const user = await renderLoadedForm();
    const symbolInput = screen.getByLabelText(messages.forecastSymbol);

    await user.clear(symbolInput);
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    await user.type(symbolInput, "$");

    expect(
      screen.getByText(messages.forecastSymbolInvalid),
    ).toBeInTheDocument();
    expect(symbolInput).toHaveAttribute("aria-invalid", "true");

    await user.clear(symbolInput);
    await user.type(symbolInput, "ETHUSDT");

    expect(
      screen.queryByText(messages.forecastSymbolInvalid),
    ).not.toBeInTheDocument();
    expect(symbolInput).not.toHaveAttribute("aria-invalid");
  });

  it("keeps the candles error while editing an invalid value", async () => {
    const user = await renderLoadedForm();
    const candlesInput = screen.getByLabelText(messages.forecastCandles);

    await user.clear(candlesInput);
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    await user.type(candlesInput, "5");

    expect(screen.getByText(messages.forecastCandlesMin)).toBeInTheDocument();
    expect(candlesInput).toHaveAttribute("aria-invalid", "true");
  });

  it("treats selects like text inputs for blur, revalidation, and focus", async () => {
    const user = await renderLoadedForm();
    const marketSelect = screen.getByLabelText(messages.forecastMarket);

    fireEvent.change(marketSelect, { target: { value: "bogus" } });
    fireEvent.blur(marketSelect);

    expect(
      screen.getByText(messages.forecastOptionInvalid),
    ).toBeInTheDocument();
    expect(marketSelect).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(marketSelect, { target: { value: "forex" } });

    expect(
      screen.queryByText(messages.forecastOptionInvalid),
    ).not.toBeInTheDocument();
    expect(marketSelect).not.toHaveAttribute("aria-invalid");

    fireEvent.change(marketSelect, { target: { value: "bogus" } });
    await user.click(
      screen.getByRole("button", { name: messages.forecastSubmit }),
    );

    expect(marketSelect).toHaveAttribute("aria-invalid", "true");
    expect(marketSelect).toHaveFocus();
  });
});
