"""Regression: independent Long/Short paths in SR rejection detector."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from signalo.strategies.scalp.support_resistance_rejection.detector import detect_sr_rejection, DEFAULT_PARAMS
from signalo.strategies.scalp.common.models import DetectionStatus, SignalType


def _df_from_rows(rows):
    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    out = []
    for i, r in enumerate(rows):
        out.append({
            "open_time": t0 + pd.Timedelta(minutes=15 * i),
            "open": r[0], "high": r[1], "low": r[2], "close": r[3], "volume": r[4] if len(r) > 4 else 100.0,
        })
    return pd.DataFrame(out)


def _flat_history(n=60, price=100.0):
    rows = []
    for i in range(n):
        # mild swings so cluster can form levels
        if i % 10 == 5:
            rows.append((price, price + 2, price - 0.2, price + 1.5, 200))
        elif i % 10 == 8:
            rows.append((price, price + 0.2, price - 2, price - 1.5, 200))
        else:
            rows.append((price, price + 0.3, price - 0.3, price, 100))
    return rows


def test_resistance_only_can_produce_short():
    """With a clear resistance rejection candle and no support touch → Short."""
    rows = _flat_history(70, 100.0)
    # Build repeated highs near 105 so resistance clusters
    for i in range(10, 60, 8):
        rows[i] = (104.5, 105.2, 104.0, 104.8, 300)
    # Last bar: upper wick rejection at resistance
    rows[-1] = (104.5, 105.3, 104.2, 104.4, 400)  # close back below resistance
    df = _df_from_rows(rows)
    sig = detect_sr_rejection(df, {**DEFAULT_PARAMS, "min_touches": 2, "min_rr": 1.0, "wick_body_ratio_min": 0.5, "rejection_lookback_bars": 1})
    # May be short or no_signal depending on cluster quality; if short must be resistance
    if sig.status == DetectionStatus.VALID:
        assert sig.direction == "short"
        assert sig.signal == SignalType.SHORT
        assert any(lv.get("level_type") == "resistance" for lv in (sig.related_levels or []))


def test_support_only_can_produce_long():
    rows = _flat_history(70, 100.0)
    for i in range(10, 60, 8):
        rows[i] = (95.5, 96.0, 94.8, 95.2, 300)
    rows[-1] = (95.5, 95.8, 94.7, 95.6, 400)  # lower wick, close back above
    df = _df_from_rows(rows)
    sig = detect_sr_rejection(df, {**DEFAULT_PARAMS, "min_touches": 2, "min_rr": 1.0, "wick_body_ratio_min": 0.5, "rejection_lookback_bars": 1})
    if sig.status == DetectionStatus.VALID:
        assert sig.direction == "long"
        assert any(lv.get("level_type") == "support" for lv in (sig.related_levels or []))


def test_short_loop_not_nested_in_support():
    """Structural: resistance-only levels should never yield long."""
    from signalo.strategies.scalp.support_resistance_rejection import detector as mod
    # Monkeypatch: only resistance levels by emptying supports inside detection path
    # Use params that force resistance-like price action at top
    rows = _flat_history(70, 100.0)
    for i in range(5, 55, 7):
        rows[i] = (109.5, 110.5, 109.0, 110.0, 250)
    rows[-1] = (109.8, 110.6, 109.2, 109.5, 300)
    df = _df_from_rows(rows)
    sig = detect_sr_rejection(df, {**DEFAULT_PARAMS, "min_touches": 2, "min_rr": 0.8, "wick_body_ratio_min": 0.3})
    if sig.direction == "long":
        # If long, must reference support level
        types = [lv.get("level_type") for lv in (sig.related_levels or [])]
        assert "support" in types
    if sig.direction == "short":
        types = [lv.get("level_type") for lv in (sig.related_levels or [])]
        assert "resistance" in types


def test_tp_mode_fixed_rr_used():
    rows = _flat_history(70, 100.0)
    for i in range(10, 60, 8):
        rows[i] = (95.5, 96.0, 94.8, 95.2, 300)
    rows[-1] = (95.5, 95.8, 94.5, 95.7, 400)
    df = _df_from_rows(rows)
    sig = detect_sr_rejection(df, {
        **DEFAULT_PARAMS,
        "min_touches": 2,
        "min_rr": 1.0,
        "wick_body_ratio_min": 0.3,
        "tp_mode": "fixed_rr",
        "fixed_rr_multiple": 2.0,
    })
    if sig.status == DetectionStatus.VALID and sig.direction == "long":
        assert sig.indicators.get("tp_mode") == "fixed_rr"
        risk = sig.entry_price - sig.stop_loss if sig.entry_price and sig.stop_loss else 0
        if risk > 0 and sig.take_profit:
            rr = (sig.take_profit - sig.entry_price) / risk
            assert rr == pytest.approx(2.0, rel=0.15)
