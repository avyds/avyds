import { expect, test } from "@playwright/test";
import { messages } from "../src/lib/messages";
import { registerUser } from "./helpers";

test.describe("authentication", () => {
  test("redirects an unauthenticated visitor to the login page", async ({
    page,
  }) => {
    await page.goto("/dashboard");

    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole("heading", { name: messages.login }),
    ).toBeVisible();
    await expect(page.getByLabel(messages.email)).toBeVisible();
    await expect(page.getByLabel(messages.password, { exact: true })).toBeVisible();
  });

  test("registers a new user and shows dashboard usage", async ({ page }) => {
    const user = await registerUser(page);

    await expect(page.getByText(user.email, { exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: messages.usageTitle }),
    ).toBeVisible();
    await expect(page.getByText(messages.planFree, { exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: messages.recentJobsTitle }),
    ).toBeVisible();
    await expect(page.getByText(messages.noJobsYet)).toBeVisible();
  });
});
