# Modular Trading Intelligence Layer

This additive package preserves the existing forecasting core and adds quality gates, leakage-aware targets, walk-forward splits, probability and uncertainty estimates, regime and structure analysis, risk sizing, signal lifecycle primitives, backtesting, Monte Carlo, drift detection, audit fields, and a versioned FastAPI router.

The default mode is `PAPER`. Missing external data is represented as unavailable rather than zero. Exceptions fail closed to `NO_TRADE`. Existing `fast.py`, `main2.py`, `models.py`, `indi.py`, and `data_pipeline.py` behavior is preserved.
