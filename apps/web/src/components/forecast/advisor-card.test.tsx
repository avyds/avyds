import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ForecastLlmAnalysis, ForecastResult } from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { AdvisorCard } from "./advisor-card";
import resultFixture from "../../../../../contracts/v1/fixtures/forecast-result.valid.json";

const baseResult = resultFixture as ForecastResult;

const okAdvisor: ForecastLlmAnalysis = {
  status: "ok",
  direction: "long",
  confidencePct: 62.5,
  summaryFa: "شرایط تکنیکال متمایل به صعود است.",
  reasons: ["EMA12 بالای EMA26 است"],
  risks: ["واگرایی احتمالی مومنتوم"],
  model: "advisor-model-v1",
  promptVersion: "llm-prompt-v1",
  inputHash: "abc123",
  latencyMs: 800,
};

describe("AdvisorCard", () => {
  it("renders nothing when the result has no advisory block", () => {
    const { container } = render(<AdvisorCard result={baseResult} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("shows a calm unavailable state for non-ok statuses", () => {
    render(
      <AdvisorCard
        result={{
          ...baseResult,
          llm: { ...okAdvisor, status: "offline", direction: "unknown" },
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: messages.forecastAdvisorTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastAdvisorSubtitle),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastAdvisorUnavailable),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastAdvisorUnavailableHint),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(okAdvisor.summaryFa),
    ).not.toBeInTheDocument();
  });

  it("renders the summary, direction, confidence, reasons and risks", () => {
    render(<AdvisorCard result={{ ...baseResult, llm: okAdvisor }} />);

    expect(
      screen.getByRole("heading", { name: messages.forecastAdvisorTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(okAdvisor.summaryFa)).toBeInTheDocument();
    expect(
      screen.getByText(messages.forecastAdvisorDirectionLong),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(messages.forecastAdvisorConfidence).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { name: messages.forecastAdvisorReasons }),
    ).toBeInTheDocument();
    expect(screen.getByText(okAdvisor.reasons[0])).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: messages.forecastAdvisorRisks }),
    ).toBeInTheDocument();
    expect(screen.getByText(okAdvisor.risks[0])).toBeInTheDocument();
  });

  it("does not show the model name or response time", () => {
    render(<AdvisorCard result={{ ...baseResult, llm: okAdvisor }} />);

    const card = screen.getByRole("region", {
      name: messages.forecastAdvisorTitle,
    });

    expect(screen.queryByText(okAdvisor.model)).not.toBeInTheDocument();
    expect(card.textContent ?? "").not.toContain(messages.forecastMilliseconds);
  });

  it("never shows the raw product name 'LLM' in the UI", () => {
    render(<AdvisorCard result={{ ...baseResult, llm: okAdvisor }} />);

    const card = screen.getByRole("region", {
      name: messages.forecastAdvisorTitle,
    });

    expect(card.textContent ?? "").not.toMatch(/LLM/i);
  });
});
