import { expect, type Page } from "@playwright/test";
import { messages } from "../src/lib/messages";

const E2E_PASSWORD = "E2ePassword123!";

export const E2E_ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@example.com",
  password: process.env.E2E_ADMIN_PASSWORD ?? "E2eAdminPassword123!",
} as const;

export const E2E_CUSTOMER = {
  email: process.env.E2E_CUSTOMER_EMAIL ?? "e2e-customer@example.com",
  password: process.env.E2E_CUSTOMER_PASSWORD ?? "E2eCustomerPassword123!",
} as const;

export interface E2eUser {
  email: string;
  password: string;
}

/** A unique email so repeated runs never collide on the disposable database. */
export function uniqueEmail(): string {
  const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `e2e-${nonce}@example.com`;
}

/**
 * Registers through the real UI and waits until the authenticated dashboard
 * has replaced the register page. Each Playwright test gets a fresh context,
 * so no logout or manual cookie cleanup is required.
 */
export async function loginUser(
  page: Page,
  user: { email: string; password: string },
): Promise<void> {
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: messages.login }),
  ).toBeVisible();

  await page.getByLabel(messages.email).fill(user.email);
  await page.getByLabel(messages.password, { exact: true }).fill(user.password);
  await page
    .getByRole("button", { name: messages.login, exact: true })
    .click();

  await expect(page).toHaveURL(/\/dashboard\/?$/);
  await expect(
    page.getByRole("heading", { name: messages.dashboard }),
  ).toBeVisible();
}

export async function registerUser(page: Page): Promise<E2eUser> {
  const user: E2eUser = {
    email: uniqueEmail(),
    password: E2E_PASSWORD,
  };

  await page.goto("/register");
  await expect(
    page.getByRole("heading", { name: messages.register }),
  ).toBeVisible();

  await page.getByLabel(messages.email).fill(user.email);
  await page.getByLabel(messages.password, { exact: true }).fill(user.password);
  await page
    .getByRole("button", { name: messages.register, exact: true })
    .click();

  await expect(page).toHaveURL(/\/dashboard\/?$/);
  await expect(
    page.getByRole("heading", { name: messages.dashboard }),
  ).toBeVisible();

  return user;
}
