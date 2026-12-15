"""Regression: old VALID must not shadow newer actionable candidates."""
from __future__ import annotations

from signalo.strategies.scalp.common.models import DetectionStatus, SignalType, TradeSignal
from signalo.strategies.scalp.breakout_retest.detector import detect_breakout_retest
import pandas as pd
import numpy as np


def _synth_df(n=80, base=100.0):
    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    rows = []
    for i in range(n):
        rows.append({
            "open_time": t0 + pd.Timedelta(minutes=5 * i),
            "open": base, "high": base + 1, "low": base - 1, "close": base, "volume": 100.0,
        })
    return pd.DataFrame(rows)


def test_rank_prefers_newer_valid_over_expired():
    """Simulate two candidates via monkeypatch on _check results by injecting rank path."""
    # Unit-test rank logic by calling detect with controlled candidates via patch
    from signalo.strategies.scalp.breakout_retest import detector as mod

    old_check = mod._check
    calls = {"n": 0}

    def fake_check(df, atr_s, vol_ma, level, direction, p, last):
        # First level → old VALID at index last-20 (will expire)
        # Second level → fresh VALID at last-1
        calls["n"] += 1
        if calls["n"] == 1:
            return TradeSignal(
                signal=SignalType.LONG, status=DetectionStatus.VALID, direction="long",
                signal_index=last - 20, signal_price=100.0, entry_price=100.0,
                stop_loss=98.0, take_profit=104.0, risk_reward_ratio=2.0,
                reason="old", related_levels=[{"price": 99.0, "level_type": "resistance"}],
                indicators={},
            )
        if calls["n"] == 2:
            return TradeSignal(
                signal=SignalType.LONG, status=DetectionStatus.VALID, direction="long",
                signal_index=last - 1, signal_price=101.0, entry_price=101.0,
                stop_loss=99.0, take_profit=105.0, risk_reward_ratio=2.0,
                reason="fresh", related_levels=[{"price": 100.0, "level_type": "resistance"}],
                indicators={},
            )
        return None

    mod._check = fake_check
    try:
        df = _synth_df(80)
        # Need enough swings so res_levels non-empty — patch cluster instead
        mod.cluster_levels = lambda *a, **k: [
            {"price": 99.0, "level_type": "resistance", "touches": 3, "strength": 0.5, "last_index": 10},
            {"price": 100.0, "level_type": "resistance", "touches": 3, "strength": 0.5, "last_index": 20},
        ]
        mod.swing_highs_lows = lambda *a, **k: ([{"index": 10, "price": 99}], [])
        sig = detect_breakout_retest(df, {"max_signal_age_bars": 5, "min_touches": 1})
    finally:
        mod._check = old_check

    assert sig.status == DetectionStatus.VALID, f"expected VALID fresh, got {sig.status} {sig.reason}"
    assert sig.signal_index == len(df) - 1 - 1  # last-1
    assert sig.reason == "fresh"
    cands = (sig.indicators or {}).get("candidates") or []
    assert len(cands) >= 2
    statuses = [c["status"] for c in cands]
    assert "EXPIRED" in statuses  # old one expired
    assert "VALID" in statuses


def test_rank_prefers_waiting_over_only_expired():
    from signalo.strategies.scalp.breakout_retest import detector as mod
    old_check = mod._check

    def fake_check(df, atr_s, vol_ma, level, direction, p, last):
        if level["price"] == 99.0:
            return TradeSignal(
                signal=SignalType.NO_SIGNAL, status=DetectionStatus.EXPIRED, direction="long",
                signal_index=last - 30, reason="old_expired",
                related_levels=[{"price": 99.0}], indicators={},
            )
        return TradeSignal(
            signal=SignalType.WAIT, status=DetectionStatus.WAITING, direction="long",
            signal_index=last - 2, reason="awaiting_retest",
            related_levels=[{"price": 100.0}], indicators={},
        )

    mod._check = fake_check
    mod.cluster_levels = lambda *a, **k: [
        {"price": 99.0, "touches": 2, "strength": 0.4, "last_index": 5},
        {"price": 100.0, "touches": 2, "strength": 0.4, "last_index": 15},
    ]
    mod.swing_highs_lows = lambda *a, **k: ([{"index": 5, "price": 99}], [])
    try:
        sig = detect_breakout_retest(_synth_df(60), {"max_signal_age_bars": 5})
    finally:
        mod._check = old_check

    assert sig.status == DetectionStatus.WAITING
    assert sig.reason == "awaiting_retest"
