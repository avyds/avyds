import { randomBytes } from "node:crypto";

import { expect, type Page } from "@playwright/test";
import { messages } from "../src/lib/messages";

// Issue #29: no tracked literal passwords. `make test-e2e` generates the
// seeded admin/customer passwords per run (openssl) into a gitignored temp
// env file and exports them for both Compose and Playwright; importing this
// module without them fails fast with the instructions below.
function requiredSeedPassword(name: "E2E_ADMIN_PASSWORD" | "E2E_CUSTOMER_PASSWORD"): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is required for E2E specs. Run via \`make test-e2e\` (it generates per-run E2E passwords), ` +
        `or export ${name} with the same value used to seed the running stack.`,
    );
  }
  return value;
}

export const E2E_ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@example.com",
  password: requiredSeedPassword("E2E_ADMIN_PASSWORD"),
} as const;

export const E2E_CUSTOMER = {
  email: process.env.E2E_CUSTOMER_EMAIL ?? "e2e-customer@example.com",
  password: requiredSeedPassword("E2E_CUSTOMER_PASSWORD"),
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
    // Fresh random password per registration (issue #29): the account is
    // disposable and its email is unique, so nothing usable is committed.
    // Suffix keeps the API register policy (min length, mixed classes)
    // satisfied regardless of the hex body.
    password: `${randomBytes(18).toString("hex")}Aa1!`,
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
