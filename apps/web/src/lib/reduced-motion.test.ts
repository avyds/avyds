/**
 * Guards the reduced-motion contract declared in `app/globals.css`.
 *
 * The rules are read from the real stylesheet instead of being duplicated
 * here, so a new long transition (hover lifts, usage bars, …) cannot silently
 * escape the global neutralisation again.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const GLOBALS_CSS = join(process.cwd(), "src", "app", "globals.css");
const css = readFileSync(GLOBALS_CSS, "utf8");

/** Returns the declarations of the first `@media (query)` block. */
function mediaBlock(source: string, query: string): string {
  const start = source.indexOf(`@media (${query})`);
  if (start === -1) throw new Error(`Missing @media (${query})`);

  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }

  throw new Error(`Unbalanced @media (${query})`);
}

const reducedMotion = mediaBlock(css, "prefers-reduced-motion: reduce");

describe("reduced motion", () => {
  it("neutralises transitions and animations for every element", () => {
    expect(reducedMotion).toMatch(
      /\*,\s*\*::before,\s*\*::after\s*\{[^}]*transition-duration:\s*0?\.01ms\s*!important/,
    );
    expect(reducedMotion).toMatch(
      /\*,\s*\*::before,\s*\*::after\s*\{[^}]*animation-duration:\s*0?\.01ms\s*!important/,
    );
  });

  it("stops infinite animations after one imperceptible iteration", () => {
    // Without this, an infinite spinner would run at 0.01ms per loop.
    expect(reducedMotion).toMatch(
      /animation-iteration-count:\s*1\s*!important/,
    );
    expect(reducedMotion).toMatch(/animation-delay:\s*0s\s*!important/);
    expect(reducedMotion).toMatch(/transition-delay:\s*0s\s*!important/);
  });

  it("disables smooth scrolling", () => {
    expect(css).toMatch(/html\s*\{[^}]*scroll-behavior:\s*smooth/);
    expect(reducedMotion).toMatch(/scroll-behavior:\s*auto(?:\s*!important)?/);
  });

  it("disables the transform-carrying project animations", () => {
    expect(reducedMotion).toMatch(
      /\.animate-rise,\s*\.animate-spin\s*\{[^}]*animation:\s*none/,
    );
  });

  it("keeps focus indicators visible", () => {
    // Focus rings use `outline` on :focus-visible; the reduced-motion block
    // must not hide or shrink them.
    expect(css).toMatch(
      /:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-mint-700\)/,
    );
    expect(reducedMotion).not.toMatch(/outline(?:-width|-style)?:\s*(none|0)\b/);
  });
});
