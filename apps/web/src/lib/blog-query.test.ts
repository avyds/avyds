import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { formatBlogDate } from "./blog-query";

describe("formatBlogDate", () => {
  it("returns an empty string for missing dates", () => {
    expect(formatBlogDate(null)).toBe("");
    expect(formatBlogDate("")).toBe("");
  });

  it("passes through unparseable dates", () => {
    expect(formatBlogDate("not-a-date")).toBe("not-a-date");
  });

  it("renders the seed post on the UTC Persian-calendar day", () => {
    // 2026-12-15T19:06:33.928Z is already 2026-12-16 in UTC+5:30 and beyond,
    // which used to flip the text to ۱۴۰۵/۹/۲۵ after hydration (#150).
    expect(formatBlogDate("2026-12-15T19:06:33.928Z")).toBe("۱۴۰۵/۹/۲۴");
  });

  it("stays independent of the process timezone", () => {
    // The formatter pins UTC, so these instants render on their UTC day even
    // when the test runner's local timezone is east of UTC.
    expect(formatBlogDate("2026-11-01T00:00:00.000Z")).toBe("۱۴۰۵/۸/۱۰");
    expect(formatBlogDate("2026-12-31T20:00:00.000Z")).toBe("۱۴۰۵/۱۰/۱۰");
  });

  it("never falls back to an option-less toLocaleDateString call", () => {
    // jsdom's global URL resolves relative to the document origin, so build
    // the path from the test file location with node:path instead.
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "blog-query.ts"),
      "utf8",
    );
    const localeDateCalls = source.match(/toLocaleDateString\([^)]*\)/g) ?? [];

    for (const call of localeDateCalls) {
      expect(call).toContain("timeZone");
    }
  });
});
