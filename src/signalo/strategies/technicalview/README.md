# TechnicalView

`technicalview` creates a deterministic OHLCV chart from the project's existing market-data crawler and NewPredictor. It displays only the requested final 15–50 candles, while structural levels are calculated from the complete requested analysis sample. A blank future area is reserved for the separately colored NewPredictor ML arrow.

## Run

Interactive terminal mode:

```bash
python3 technicalview/test.py
```

The prompts default to `INJUSDT`, `5m`, 500 analysis candles, and 40 displayed candles. The requested example can also be run directly:

```bash
python3 technicalview/test.py --symbol INJ --timeframe 5m --analysis-candles 500 --chart-candles 40 --market crypto
```

`INJ` is normalized to `INJUSDT` for crypto. Images and a JSON report are saved to `results/technicalview/`. Filenames include symbol, timeframe, displayed-candle count, analyzed-candle count, and a UTC timestamp. PNG rendering uses Matplotlib; Pillow normalizes the final PNG to RGB.

## Reused logic and chart definitions

- **Market data:** existing `data_pipeline.CandleCrawler`; one extra bar is requested so an unfinished exchange candle can be discarded while retaining the requested number of closed candles.
- **Swing points:** closed-bar local extrema confirmed by two bars on each side, matching the default pivot confirmation in `alirezastrategy.strategy_rules`.
- **Support/resistance:** all confirmed swing-low/high reactions in the full analysis dataset are grouped into ATR-aware price zones. A zone needs at least two distinct confirmed reversals, with nearby pivot events separated by at least five bars; its grouping tolerance is the greater of 0.60×median ATR and 0.4% of price. A decisive close invalidates the current zone lifecycle; two new confirmed rejections after that break can establish a fresh active zone. Every surviving zone is drawn, including those first formed before the displayed chart window. Line width increases with the number of confirmed reversals.
- **Channel:** regression centerline and residual-width bands, following the movement-channel approach in `alirezastrategy.core._render_chart`, fitted to as many as 120 of the full analysis candles and projected through the visible/future chart area.
- **LEG:** reuses `detect_htf_trend`, `resample_ohlcv` and the shared LEG definition in `alirezastrategy/leg_definition.py` (`detect_all_legs`). A LEG is a move between a confirmed **price floor** and a confirmed **price ceiling**; anchors come from candle open/close bodies so a wick-only spike can never define a LEG. **TechnicalView draws every LEG that exists inside the visible window** (newest one highlighted, older ones dashed) and the scan covers all available closed candles with no candle-count limit. A LEG whose origin predates the window is clipped by interpolating along the real LEG line instead of widening the price axis. Advisory gates (reference interaction, detector consensus, anchor validation) are reported in `leg_drawing_gate` but never remove a LEG from the chart.
- **Fibonacci: intentionally not drawn in TechnicalView.** `fibonacci.status` is `DISABLED_IN_TECHNICALVIEW`, no levels are computed or drawn, and Fibonacci never influences the price axis. Fibonacci belongs to AlirezaStrategy only.
- **Chart Fibonacci orientation:** not applicable here — TechnicalView draws no Fibonacci at all (see above).
- **Order block:** reuses AlirezaStrategy's custom LTF spinning-top/connected-pair detection over the complete supplied dataset (not just the last 50 bars). A later close through the block's invalidation edge removes it; an older still-active block is extended forward to the future area.
- **Flag:** an independent optional visualization heuristic (impulse plus compact counter-slope consolidation), not an AlirezaStrategy rule.
- **`lag`:** no separate `lag` detector/definition was found in the source; it is not silently replaced with `flag` and is not drawn unless a project definition/detector is added.
- **Rule-based direction:** separate explanatory bias assembled from confirmed swing structure, channel slope/position, proximity to surviving three-reversal support/resistance levels, and the optional flag heuristic. It is not the NewPredictor decision.
- **AI arrow:** from NewPredictor's one-candle `prediction.candle_1`; its distinct cyan (UP) or pink (DOWN) arrow is explicitly labeled `AI PREDICTION`. No projected candle bars are fabricated.

The structural direction and ML prediction can disagree; both are intentionally shown rather than silently reconciled. Prediction, support/resistance, and technical patterns are analysis outputs, not guarantees or trading instructions. The JSON report retains the NewPredictor metrics and the technical detections.
