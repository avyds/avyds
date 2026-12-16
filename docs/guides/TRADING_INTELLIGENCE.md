# Modular Trading Intelligence Layer

This additive package preserves the existing forecasting core and adds quality gates, leakage-aware targets, walk-forward splits, probability and uncertainty estimates, regime and structure analysis, risk sizing, signal lifecycle primitives, backtesting, Monte Carlo, drift detection, audit fields, and a versioned FastAPI router.

The default mode is `PAPER`. Missing external data is represented as unavailable rather than zero. Exceptions fail closed to `NO_TRADE`. Existing `signalo.app` (`src/signalo/app.py`), `signalo.cli` (`src/signalo/cli.py`), `signalo.core.models`, `signalo.core.indi`, and `signalo.core.data_pipeline` behavior is preserved.
