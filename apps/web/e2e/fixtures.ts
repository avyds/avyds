import { expect, test as base, type Page } from "@playwright/test";

// Issue #36: the edge nginx serves a Content-Security-Policy for every web
// route, so any blocked resource shows up as a console error such as
// "Refused to load ... because it violates the following Content Security
// Policy directive". Failing the test on those keeps a future dependency or
// asset origin from silently breaking under the policy.
const CSP_VIOLATION = /content security policy|refused to (load|execute|apply|connect|eval)/i;

function collectCspViolations(page: Page): string[] {
  const violations: string[] = [];
  const record = (text: string): void => {
    if (CSP_VIOLATION.test(text)) {
      violations.push(text);
    }
  };
  page.on("console", (message) => {
    if (message.type() === "error") {
      record(message.text());
    }
  });
  page.on("pageerror", (error) => record(error.message));
  return violations;
}

// Auto fixture: every spec that imports `test` from this module gets the
// guard without changing its own flow. Assertion runs after the test body,
// so the reported failure lists all violations seen during the test.
export const test = base.extend<{ cspGuard: void }>({
  cspGuard: [
    async ({ page }, use) => {
      const violations = collectCspViolations(page);
      await use();
      expect(
        violations,
        `CSP violations:\n${violations.join("\n")}`,
      ).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
