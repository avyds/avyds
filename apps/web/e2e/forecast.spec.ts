import { randomUUID } from "node:crypto";
import { expect, test } from "./fixtures";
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

  // Issue #155: blur validation used to mount a new error line above the
  // submit button between mousedown and mouseup, so the first activation was
  // released over the error text and click/submit never fired. The error slot
  // is now always mounted, so the button must not move when an error appears.
  test("keeps the submit button stable so the first click after a blur error is not lost", async ({
    page,
  }) => {
    await registerUser(page);
    await page.goto("/forecast/new");

    const candles = page.getByLabel(messages.forecastCandles);
    const symbol = page.getByLabel(messages.forecastSymbol);
    const submit = page.getByRole("button", {
      name: messages.forecastSubmit,
      exact: true,
    });
    const candlesError = page.getByText(messages.forecastCandlesMin);
    const symbolError = page.getByText(messages.forecastSymbolInvalid);

    await expect(candles).toHaveValue("500");
    await expect(submit).toBeEnabled();

    // The app shell rises in with a 0.55s translateY animation on mount;
    // measuring while it runs would capture that animation instead of the
    // error slot.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .map((animation) => animation.finished.catch(() => {})),
      ),
    );

    const forecastPosts: string[] = [];
    page.on("request", (request) => {
      if (
        request.method() === "POST" &&
        /\/api\/forecast\/?$/.test(request.url())
      ) {
        forecastPosts.push(request.url());
      }
    });

    for (const viewport of [
      { width: 320, height: 568 },
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await test.step(`${viewport.width}x${viewport.height}`, async () => {
        await page.setViewportSize(viewport);

        // Back to valid values so the previous errors clear before measuring.
        await candles.fill("500");
        await symbol.fill("BTCUSDT");
        await expect(candlesError).toHaveCount(0);
        await expect(symbolError).toHaveCount(0);

        // Put the button in view before measuring so the click itself does
        // not scroll between the two samples.
        await submit.scrollIntoViewIfNeeded();

        // Document-space Y is invariant to scrolling.
        const buttonY = () =>
          submit.evaluate(
            (element) => element.getBoundingClientRect().top + window.scrollY,
          );

        // 1) A one-line message (candles).
        const beforeCandles = await buttonY();

        await candles.fill("0");
        // One activation: mousedown triggers blur validation, mouseup and
        // click must still land on the button.
        await submit.click();

        await expect(candlesError).toBeVisible();
        expect(
          Math.abs((await buttonY()) - beforeCandles),
        ).toBeLessThanOrEqual(2);

        // The click was not swallowed: submit ran and moved focus to the
        // first invalid control instead of leaving it on the button.
        await expect(candles).toBeFocused();

        // 2) A message that wraps to two lines at narrow widths (symbol).
        await candles.fill("500");
        await expect(candlesError).toHaveCount(0);

        const beforeSymbol = await buttonY();

        await symbol.fill("$");
        await submit.click();

        await expect(symbolError).toBeVisible();
        expect(
          Math.abs((await buttonY()) - beforeSymbol),
        ).toBeLessThanOrEqual(2);
        await expect(symbol).toBeFocused();
        expect(forecastPosts).toHaveLength(0);

        if (viewport.width === 320) {
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth),
          ).toBeLessThanOrEqual(viewport.width);
        }
      });
    }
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

// Issue #155 also reproduced on touch: the tap is released over the error
// line inserted between touchstart and the synthesized click.
test.describe("forecast on touch", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 812 },
  });

  test("a single tap on submit after a blur error is not lost", async ({
    page,
  }) => {
    await registerUser(page);
    await page.goto("/forecast/new");

    const candles = page.getByLabel(messages.forecastCandles);
    const submit = page.getByRole("button", {
      name: messages.forecastSubmit,
      exact: true,
    });

    await expect(candles).toHaveValue("500");
    await expect(submit).toBeEnabled();

    await candles.fill("0");
    await submit.tap();

    await expect(page.getByText(messages.forecastCandlesMin)).toBeVisible();
    await expect(candles).toBeFocused();
  });
});
