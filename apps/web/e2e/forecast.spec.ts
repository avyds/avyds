import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { messages } from "../src/lib/messages";
import { registerUser } from "./helpers";

const JOB_ID_PATTERN =
  /\/forecast\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RESULT_HEADINGS = [
  messages.forecastPriceTitle,
  messages.forecastSignalTitle,
  messages.forecastRiskTitle,
  messages.forecastLevelsTitle,
  messages.forecastModelsTitle,
  messages.forecastWarningsTitle,
];

test.describe("forecast", () => {
  test("submits a forecast, polls to DONE, and shows chart and summary", async ({
    page,
  }) => {
    await registerUser(page);

    await page.goto("/forecast/new");
    await expect(
      page.getByRole("heading", { name: messages.newForecast }),
    ).toBeVisible();

    // Wait for /me/usage to populate the form, then verify the documented
    // fixture-friendly defaults are still in place.
    await expect(page.getByLabel(messages.forecastSymbol)).toHaveValue(
      "BTCUSDT",
    );
    await expect(page.getByLabel(messages.forecastTimeframe)).toHaveValue("4h");
    await expect(page.getByLabel(messages.forecastCandles)).toHaveValue("500");

    await page
      .getByRole("button", { name: messages.forecastSubmit, exact: true })
      .click();

    await expect(page).toHaveURL(JOB_ID_PATTERN);

    // The result page owns polling; this assertion only waits for DONE.
    await expect(
      page.getByText(messages.jobStatusDone, { exact: true }),
    ).toBeVisible();

    for (const heading of RESULT_HEADINGS) {
      await expect(
        page.getByRole("heading", { name: heading, exact: true }),
      ).toBeVisible();
    }

    // News is disabled in the E2E overlay; the engine must surface the
    // offline warning rather than attempting an external news request.
    await expect(
      page.getByText(messages.forecastWarningNewsOffline),
    ).toBeVisible();

    await expect(
      page.getByRole("img", { name: messages.forecastChartAriaLabel }),
    ).toBeVisible();

    const rawJsonDetails = page
      .locator("details")
      .filter({ hasText: messages.forecastResultRawJson });
    await expect(rawJsonDetails).toBeVisible();

    await page
      .getByRole("link", { name: messages.forecastResultBackToDashboard })
      .click();

    await expect(page).toHaveURL(/\/dashboard\/?$/);

    const dailyUsage = page.getByRole("progressbar", {
      name: messages.dailyUsage,
    });
    await expect(dailyUsage).toBeVisible();
    await expect(dailyUsage).toHaveAttribute("aria-valuenow", /^[1-9]\d*$/);
  });

  test("runs a catalog strategy and renders its chart overlays", async ({
    page,
  }) => {
    await registerUser(page);
    await page.goto("/forecast/new");

    await expect(page.getByLabel(messages.forecastSymbol)).toHaveValue(
      "BTCUSDT",
    );

    await page
      .getByRole("button", { name: messages.forecastModeStrategy })
      .click();
    await page
      .getByLabel(messages.forecastStrategySelect)
      .selectOption("technicalview_no_ai");

    await page
      .getByRole("button", { name: messages.forecastSubmit, exact: true })
      .click();

    await expect(page).toHaveURL(JOB_ID_PATTERN);
    await expect(
      page.getByText(messages.jobStatusDone, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Technical View (No AI)" }),
    ).toBeVisible();
    await expect(
      page.getByRole("img", { name: messages.forecastChartAriaLabel }),
    ).toBeVisible();
  });

  test("shows the not-found state for an unknown forecast id", async ({
    page,
  }) => {
    await registerUser(page);

    await page.goto(`/forecast/${randomUUID()}`);

    await expect(
      page.getByText(messages.forecastResultNotFound, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(messages.forecastResultNotFoundDescription),
    ).toBeVisible();
  });
});
