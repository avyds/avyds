/**
 * Guards the WCAG contrast of the design tokens declared in `app/globals.css`.
 *
 * The tokens are parsed from the CSS instead of duplicated here, so this test
 * cannot drift from the real palette. Ratios use the WCAG 2.x relative
 * luminance formula (4.5:1 for normal text, 3:1 for large text and graphical
 * objects).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

// Vitest runs with the web app as its working directory (see package.json).
const SRC_ROOT = join(process.cwd(), "src");
const GLOBALS_CSS = join(SRC_ROOT, "app", "globals.css");
const WHITE = "#ffffff";

function parseTokens(css: string): Map<string, string> {
  const tokens = new Map<string, string>();
  const declaration = /--color-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g;
  for (const match of css.matchAll(declaration)) {
    const name = match[1];
    const value = match[2];
    if (name && value) tokens.set(name, value);
  }
  return tokens;
}

const tokens = parseTokens(readFileSync(GLOBALS_CSS, "utf8"));

function token(name: string): string {
  const value = tokens.get(name);
  if (!value) throw new Error(`Unknown color token: ${name}`);
  return value;
}

function channel(value: number): number {
  const srgb = value / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const digits = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((offset) =>
    channel(Number.parseInt(digits.slice(offset, offset + 2), 16)),
  );
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function contrast(foreground: string, background: string): number {
  const [lighter, darker] = [
    luminance(foreground),
    luminance(background),
  ].sort((a, b) => b - a) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

function blend(foreground: string, background: string, alpha: number): string {
  const fg = foreground.replace("#", "");
  const bg = background.replace("#", "");
  const mixed = [0, 2, 4].map((offset) => {
    const f = Number.parseInt(fg.slice(offset, offset + 2), 16);
    const b = Number.parseInt(bg.slice(offset, offset + 2), 16);
    return Math.round(f * alpha + b * (1 - alpha))
      .toString(16)
      .padStart(2, "0");
  });
  return `#${mixed.join("")}`;
}

const TEXT_PAIRS: Array<[foreground: string, background: string, minimum: number]> =
  [
    ["muted", "canvas", 4.5],
    ["muted", "paper", 4.5],
    ["ink", "canvas", 4.5],
    ["ink", "paper", 4.5],
    ["ink-soft", "canvas", 4.5],
    ["ink-soft", "paper", 4.5],
    ["mint-800", "canvas", 4.5],
    ["mint-800", "paper", 4.5],
    ["mint-700", "paper", 4.5],
    // mint-600 is used for icons (graphical objects), not body text.
    ["mint-600", "canvas", 3],
  ];

describe("design token contrast", () => {
  it.each(TEXT_PAIRS)(
    "%s on %s meets %s:1",
    (foreground, background, minimum) => {
      const ratio = contrast(token(foreground), token(background));
      expect(ratio).toBeGreaterThanOrEqual(minimum);
    },
  );

  it("placeholder text meets 4.5:1 on the light input surface", () => {
    // Tailwind's `placeholder:` utility is applied in globals.css and in a few
    // components; validate every occurrence so an opacity modifier cannot
    // silently drop the placeholder below AA again.
    const placeholder = /placeholder:text-([a-z0-9-]+)(?:\/(\d+))?/g;
    const sources = [
      readFileSync(GLOBALS_CSS, "utf8"),
      ...tsxFiles(SRC_ROOT).map((file) => readFileSync(file, "utf8")),
    ];
    const colors = sources.flatMap((source) =>
      [...source.matchAll(placeholder)].map((match) => {
        const base = token(match[1] ?? "");
        const opacity = match[2];
        return opacity ? blend(base, WHITE, Number(opacity) / 100) : base;
      }),
    );

    expect(colors.length).toBeGreaterThan(0);
    for (const color of colors) {
      expect(contrast(color, WHITE)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("muted text with opacity meets 4.5:1 unless listed as decoration", () => {
    // `text-muted/NN` is normal text content unless it is explicitly
    // decorative. The only allowed exception is the aria-hidden em dash
    // between the billing-period dates in the usage meter; every other usage
    // must stay at/above AA on the darkest light surface (canvas).
    const decorativeExceptions = new Set([
      "components/dashboard/usage-meter.tsx:text-muted/50",
    ]);
    const opacityUsage = /text-muted\/(\d+)/g;
    const sources = [
      { path: "app/globals.css", source: readFileSync(GLOBALS_CSS, "utf8") },
      ...tsxFiles(SRC_ROOT).map((file) => ({
        path: relative(SRC_ROOT, file),
        source: readFileSync(file, "utf8"),
      })),
    ];

    const seen = new Set<string>();
    const failures: string[] = [];
    for (const { path, source } of sources) {
      for (const match of source.matchAll(opacityUsage)) {
        const key = `${path}:${match[0]}`;
        seen.add(key);
        if (decorativeExceptions.has(key)) continue;
        const color = blend(
          token("muted"),
          token("canvas"),
          Number(match[1] ?? 100) / 100,
        );
        const ratio = contrast(color, token("canvas"));
        if (ratio < 4.5) failures.push(`${key} = ${ratio.toFixed(2)}:1 on canvas`);
      }
    }

    // A stale allowlist entry fails too, so the exception is re-reviewed if
    // the decorative usage ever disappears.
    for (const exception of decorativeExceptions) {
      expect(seen).toContain(exception);
    }
    expect(failures).toEqual([]);
  });
});

function tsxFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return tsxFiles(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}
