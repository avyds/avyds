import { describe, expect, it } from "vitest";
import { formatDateTime, formatDurationMs } from "./format";

describe("formatDateTime", () => {
  it("formats timestamps in the pinned UTC timezone", () => {
    const formatted = formatDateTime("2026-12-15T19:06:33.928Z");

    expect(formatted).toContain("۲۴ آذر ۱۴۰۵");
    expect(formatted).toContain("۱۹:۰۶");
  });
});

describe("formatDurationMs", () => {
  it("keeps sub-second durations in milliseconds", () => {
    expect(formatDurationMs(950)).toBe("۹۵۰ میلی‌ثانیه");
  });

  it("formats multi-second durations in seconds", () => {
    expect(formatDurationMs(2_500)).toBe("۳ ثانیه");
  });

  it("formats long durations as minutes and seconds", () => {
    expect(formatDurationMs(117_000)).toBe("۱ دقیقه و ۵۷ ثانیه");
  });

  it("omits zero seconds for whole minutes", () => {
    expect(formatDurationMs(120_000)).toBe("۲ دقیقه");
  });

  it("carries rounded seconds into the next minute", () => {
    expect(formatDurationMs(59_600)).toBe("۱ دقیقه");
    expect(formatDurationMs(119_500)).toBe("۲ دقیقه");
    expect(formatDurationMs(119_400)).toBe("۱ دقیقه و ۵۹ ثانیه");
  });

  it("clamps negative values to zero", () => {
    expect(formatDurationMs(-10)).toBe("۰ میلی‌ثانیه");
  });
});
