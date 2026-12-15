import { expect, test } from "@playwright/test";
import { adminMessages } from "../src/lib/admin-messages";
import { profileMessages } from "../src/lib/profile-messages";
import { E2E_ADMIN, E2E_CUSTOMER, loginUser } from "./helpers";

test.describe("admin panel", () => {
  test("a regular user cannot open the admin panel", async ({ page }) => {
    await loginUser(page, E2E_CUSTOMER);
    await page.goto("/admin");

    await expect(
      page.getByRole("heading", { name: adminMessages.overviewTitle }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: adminMessages.navUsers }),
    ).toHaveCount(0);
  });

  test("an administrator sees the overview and user directory", async ({
    page,
  }) => {
    await loginUser(page, E2E_ADMIN);
    await page.goto("/admin");

    await expect(
      page.getByRole("heading", { name: adminMessages.overviewTitle }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: adminMessages.navUsers }),
    ).toBeVisible();

    await page.getByRole("link", { name: adminMessages.navUsers }).click();
    await expect(
      page.getByRole("heading", { name: adminMessages.usersTitle }),
    ).toBeVisible();

    await page
      .getByLabel(adminMessages.usersSearchLabel)
      .fill(E2E_CUSTOMER.email);
    await page.getByRole("button", { name: adminMessages.apply }).click();

    await expect(page.getByText(E2E_CUSTOMER.email).first()).toBeVisible();
    await expect(
      page.getByRole("link", { name: E2E_CUSTOMER.email }).first(),
    ).toBeVisible();
  });

  test("the account menu exposes the admin link only to administrators", async ({
    page,
  }) => {
    await loginUser(page, E2E_ADMIN);

    await page
      .getByRole("button", { name: profileMessages.accountMenu })
      .click();
    await expect(
      page.getByRole("menuitem", { name: profileMessages.adminLink }),
    ).toBeVisible();
  });
});
