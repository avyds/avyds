import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ForecastResult, ForecastStrategyInfo } from "@/lib/contracts";
import { formatNumber } from "@/lib/format";
import { messages } from "@/lib/messages";
import { StrategyCard } from "./strategy-card";
import resultFixture from "../../../../../contracts/v1/fixtures/forecast-result.valid.json";

const baseResult = resultFixture as ForecastResult;

function makeResult(
  overrides: Partial<ForecastStrategyInfo> = {},
): ForecastResult {
  return {
    ...baseResult,
    strategy: {
      id: "test_strategy",
      name: "Test Strategy",
      family: "test",
      status: "READY",
      actionability: "OBSERVATION",
      direction: "LONG",
      setupState: "VALIDATED",
      entryOrders: [],
      reasons: [],
      warnings: [],
      ...overrides,
    },
  };
}

describe("StrategyCard", () => {
  it("renders localized labels for known strategy and order enums", () => {
    render(
      <StrategyCard
        result={makeResult({
          status: "READY",
          actionability: "ACTIONABLE",
          direction: "LONG",
          setupState: "VALIDATED",
          entryOrders: [
            { price: 67_400.123456, orderType: "BUY LIMIT", status: "PENDING" },
          ],
        })}
      />,
    );

    expect(
      screen.getByText(messages.forecastStrategyDirectionLong),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastStrategySetupValidated),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(messages.forecastStrategyActionabilityActionable)
        .length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(
        `${messages.forecastStrategyActionabilityActionable} · ${messages.forecastStrategyStatusReady}`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastStrategyOrderTypeBuyLimit),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastStrategyOrderStatusPending),
    ).toBeInTheDocument();

    const ordersRegion = screen.getByRole("region", {
      name: messages.forecastStrategyOrdersTableLabel,
    });

    expect(ordersRegion).toHaveAttribute("tabindex", "0");
    expect(within(ordersRegion).getByRole("table")).toBeInTheDocument();
  });

  it("falls back to the raw value for unknown enums", () => {
    render(
      <StrategyCard
        result={makeResult({
          status: "FUTURE_STATUS",
          actionability: "FUTURE_ACTIONABILITY",
          direction: "SIDEWAYS",
          setupState: "FUTURE_SETUP",
          entryOrders: [
            { price: 100, orderType: "ICEBERG", status: "PARTIAL" },
          ],
        })}
      />,
    );

    expect(screen.getByText("SIDEWAYS")).toBeInTheDocument();
    expect(screen.getByText("FUTURE_SETUP")).toBeInTheDocument();
    expect(
      screen.getAllByText("FUTURE_ACTIONABILITY").length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText("FUTURE_ACTIONABILITY · FUTURE_STATUS"),
    ).toBeInTheDocument();
    expect(screen.getByText("ICEBERG")).toBeInTheDocument();
    expect(screen.getByText("PARTIAL")).toBeInTheDocument();
  });

  it("formats order prices with the same number helper as SignalCard", () => {
    const price = 67_400.123456;

    render(
      <StrategyCard
        result={makeResult({
          entryOrders: [
            { price, orderType: "BUY LIMIT", status: "PENDING" },
          ],
        })}
      />,
    );

    expect(screen.getByText(formatNumber(price))).toBeInTheDocument();
    expect(screen.queryByText(String(price))).not.toBeInTheDocument();
  });

  it("marks the entry-order table headers as column headers", () => {
    render(
      <StrategyCard
        result={makeResult({
          entryOrders: [
            { price: 10, orderType: "BUY LIMIT", status: "PENDING" },
          ],
        })}
      />,
    );

    const headers = screen.getAllByRole("columnheader");

    expect(headers).toHaveLength(3);

    for (const header of headers) {
      expect(header).toHaveAttribute("scope", "col");
    }

    expect(
      screen.getByRole("columnheader", {
        name: messages.forecastStrategyOrderPrice,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", {
        name: messages.forecastStrategyOrderType,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("columnheader", {
        name: messages.forecastStrategyOrderStatus,
      }),
    ).toBeInTheDocument();
  });

  it("shows a dash when an order has no type or status", () => {
    render(
      <StrategyCard
        result={makeResult({
          entryOrders: [{ price: 10 }],
          reasons: ["دلیل تست"],
        })}
      />,
    );

    expect(screen.getAllByText(messages.notAvailable).length).toBe(2);
  });
});
