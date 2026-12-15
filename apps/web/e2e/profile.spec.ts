import { expect, test } from "@playwright/test";
import { profileMessages } from "../src/lib/profile-messages";
import { E2E_CUSTOMER, loginUser } from "./helpers";

test.describe("user profile", () => {
  test("edits the profile, reads payment history and manages an API key", async ({
    page,
  }) => {
    await loginUser(page, E2E_CUSTOMER);

    await page
      .getByRole("button", { name: profileMessages.accountMenu })
      .click();
    await page
      .getByRole("menuitem", { name: profileMessages.profileLink })
      .click();

    await expect(
      page.getByRole("heading", { name: profileMessages.profileTitle }),
    ).toBeVisible();

    await page
      .getByLabel(profileMessages.displayName)
      .fill("E2E Customer Updated");
    await page
      .getByRole("button", { name: profileMessages.profileSave })
      .click();
    await expect(page.getByRole("status")).toContainText(
      profileMessages.profileSaved,
    );

    await page
      .getByRole("link", { name: profileMessages.tabPayments })
      .click();
    await expect(
      page.getByRole("heading", { name: profileMessages.paymentsTitle }),
    ).toBeVisible();
    await expect(page.getByText("Pro").first()).toBeVisible();
    await expect(
      page.getByText(profileMessages.paymentStatusPaid).first(),
    ).toBeVisible();

    await page
      .getByRole("link", { name: profileMessages.tabApiKeys })
      .click();
    await expect(
      page.getByRole("heading", { name: profileMessages.apiKeysTitle }),
    ).toBeVisible();

    await page
      .getByRole("button", { name: profileMessages.apiKeyCreate })
      .first()
      .click();
    await page
      .getByLabel(profileMessages.apiKeyName)
      .fill("e2e-playwright-key");
    await page
      .getByRole("button", { name: profileMessages.apiKeyCreate })
      .last()
      .click();
    await expect(
      page.getByText(profileMessages.apiKeyOnceTitle),
    ).toBeVisible();
    await page
      .getByRole("button", { name: profileMessages.apiKeyDismiss })
      .click();
    await expect(page.getByText("e2e-playwright-key")).toBeVisible();

    await page
      .getByRole("link", { name: profileMessages.tabSecurity })
      .click();
    await expect(
      page.getByRole("heading", { name: profileMessages.sessionsTitle }),
    ).toBeVisible();
  });

  test("opens a payment receipt from the history", async ({ page }) => {
    await loginUser(page, E2E_CUSTOMER);
    await page.goto("/profile/payments");

    await expect(
      page.getByRole("heading", { name: profileMessages.paymentsTitle }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: profileMessages.viewReceipt })
      .first()
      .click();

    await expect(
      page.getByRole("heading", { name: profileMessages.receiptTitle }),
    ).toBeVisible();
    await expect(
      page.getByText(profileMessages.receiptPaymentId),
    ).toBeVisible();
  });
});
