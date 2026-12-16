/**
 * Single source of truth for literal colors used outside CSS.
 *
 * Canvas charts (lightweight-charts), inline SVG art and Next.js metadata
 * cannot resolve CSS custom properties, so every literal color used from TSX
 * lives in this map. Values mirror the `@theme` tokens in `app/globals.css`
 * (mint/paper/ink identity plus the semantic scales); keep both files in sync
 * when the palette changes.
 */
export const chartTokens = {
  brand: {
    canvas: "#f4f3ed",
    paper: "#fcfbf7",
    ink: "#141815",
    inkSoft: "#353c36",
    muted: "#69726a",
    line: "#e3e2d8",
    lineStrong: "#cbcabe",
    mint200: "#adeccb",
    mint300: "#7cdfaf",
    mint400: "#45ce8d",
    mint500: "#1ebe77",
    mint700: "#0d7c4c",
  },
  chart: {
    background: "#fcfbf7",
    text: "#69726a",
    grid: "#e8e7dd",
    axisBorder: "#d7d6cb",
    fontFamily:
      '"Vazirmatn Variable", Vazirmatn, Tahoma, system-ui, sans-serif',
  },
  tone: {
    bullish: "#109c5f",
    bearish: "#e05252",
    neutral: "#69726a",
    entry: "#0d7c4c",
    stop: "#dc2626",
    target: "#0e7490",
    support: "#0e7490",
    resistance: "#a16207",
    level: "#4b5563",
    warning: "#be123c",
    prediction: "#7c3aed",
  },
  series: {
    ema12: "#0d7c4c",
    ema26: "#d9a441",
    bollingerUpper: "#4b5563",
    bollingerLower: "#94a3b8",
    rsi: "#7c3aed",
    macd: "#0e7490",
    macdSignal: "#d9a441",
    vwap: "#7c3aed",
    volume: "#109c5f",
    fibonacci: "#0e7490",
    pattern: "#be123c",
  },
  alpha: {
    bullish: "#109c5f66",
    bearish: "#e0525266",
    overbought: "#e0525288",
    oversold: "#109c5f88",
  },
} as const;
