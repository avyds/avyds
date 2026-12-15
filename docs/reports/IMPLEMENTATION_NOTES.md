# Implementation notes

Applied incrementally without removing the existing AlirezaStrategy, TechnicalView
or NewPredictor detectors.

## Added

- `timeframe_registry.py`: Binance Spot Kline registry, canonical normalization,
  strict validation, rank-based comparison and strategy-defined HTF resolution.
- `alirezastrategy/structure_validation.py`: independent swing/ATR LEG candidate,
  LEG reconciliation, secondary displacement/BOS order-block validation, S/R
  state validation, pivot-touch channel validation and flag validation.
- `TIMEFRAME_SOURCES.md`: official Binance documentation references and the
  calendar-month handling decision.

## Integrated

- `strategy_rules.py` now uses the shared registry, rejects unsupported
  intervals, supports `1s`/`2m`, treats `1M` as calendar-based for closed-candle
  handling/resampling, and exposes LEG consensus metadata.
- `alirezastrategy/core.py` uses the shared strategy HTF mapping and reports
  timeframe validation, detector source, consensus, confidence and validation
  metadata.
- `technicalview/chart.py` uses the same resolver, records LEG/OB/S/R/channel/
  flag/structure reconciliation, adds active-state metadata, and blocks LEG/flag
  drawing when the relevant hard validation gate is not satisfied.
- `NewPredictor` and `data_pipeline.CandleCrawler` reject invalid Binance
  intervals and emit canonical timeframe metadata.

Existing public names, API endpoints and legacy output keys were retained;
new fields are additive. No runtime execution or tests were performed while
making this change, per the requested workflow.
