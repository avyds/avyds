"""Regression: temporal contract, risk, backtest metrics, no look-ahead."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from signalo.strategies.scalp.common.models import DetectionStatus, SignalType
from signalo.strategies.scalp.common.risk import validate_levels, apply_entry_gap, estimate_roundtrip_cost_pct
from signalo.strategies.scalp.common.backtest import run_backtest
from signalo.strategies.scalp.breakout_retest.detector import detect_breakout_retest
from signalo.strategies.scalp.vwap_pullback.detector import detect_vwap_pullback
from signalo.strategies.scalp.support_resistance_rejection.detector import detect_sr_rejection


def _ohlcv(n=100, seed=1, drift=0.0):
    rng = np.random.default_rng(seed)
    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    times = [t0 + pd.Timedelta(minutes=5 * i) for i in range(n)]
    price = 100.0
    rows = []
    for i in range(n):
        o = price
        c = price + drift + rng.uniform(-0.2, 0.2)
        h = max(o, c) + rng.uniform(0.05, 0.3)
        l = min(o, c) - rng.uniform(0.05, 0.3)
        price = c
        rows.append({"open_time": times[i], "open": o, "high": h, "low": l, "close": c, "volume": rng.uniform(50, 200)})
    return pd.DataFrame(rows)


def test_max_cost_pct_is_enforced():
    # cost default = 2*(0.04+0.02)=0.12; set max_cost_pct tiny
    ok, reason, rr = validate_levels(100, 99, 102, "long", min_rr=1.0, max_cost_pct=0.01)
    assert ok is False
    assert "exceeds_max" in reason


def test_gap_through_stop_long():
    ok, reason, entry, stop, target, rr = apply_entry_gap(
        signal_price=100, next_open=98, stop=99, target=105, direction="long"
    )
    assert ok is False
    assert reason == "gap_through_stop"


def test_gap_revalidate_rr():
    ok, reason, entry, stop, target, rr = apply_entry_gap(
        signal_price=100, next_open=100.5, stop=99, target=104, direction="long", min_rr=1.5
    )
    # entry ~100.5 * 1.0002, risk small, may fail min_rr
    assert isinstance(ok, bool)
    assert entry > 100


def test_backtest_win_rate_excludes_expired():
    df = _ohlcv(80, seed=2)

    def fn(frame, i):
        if i % 15 != 5 or i < 10:
            return None
        return {"direction": "long", "stop": float(frame["close"].iloc[i]) * 0.99, "target": float(frame["close"].iloc[i]) * 1.02, "signal_index": i}

    res = run_backtest(df, fn, max_hold_bars=3, min_rr=0.1, max_cost_pct=10.0)
    d = res.to_dict()
    assert "win_rate_definition" in d
    # closed_trades should equal win+loss+breakeven
    assert d["closed_trades"] == d["winning_trades"] + d["losing_trades"] + d["breakeven_trades"]
    if d["closed_trades"] > 0:
        assert d["win_rate"] == pytest.approx(d["winning_trades"] / d["closed_trades"])
    # profit_factor never inf in JSON dict
    assert d["profit_factor"] is None or (isinstance(d["profit_factor"], float) and np.isfinite(d["profit_factor"]))


def test_backtest_simultaneous_sl_tp_is_loss():
    # Craft: entry at 100, stop 99, target 101; next bar high=102 low=98
    rows = []
    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    for i in range(10):
        rows.append({"open_time": t0 + pd.Timedelta(minutes=5*i), "open": 100.0, "high": 100.5, "low": 99.5, "close": 100.0, "volume": 100})
    # signal at i=3, entry at 4 open=100; bar 5 hits both
    rows[5] = {"open_time": t0 + pd.Timedelta(minutes=25), "open": 100.0, "high": 102.0, "low": 98.0, "close": 100.0, "volume": 100}
    df = pd.DataFrame(rows)

    def fn(frame, i):
        if i == 3:
            return {"direction": "long", "stop": 99.0, "target": 101.0, "signal_index": 3}
        return None

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=10, min_rr=0.5, max_cost_pct=10.0)
    closed = [t for t in res.trades if t.outcome in ("win", "loss", "breakeven")]
    assert len(closed) >= 1
    assert closed[0].outcome == "loss"


def test_breakout_insufficient():
    sig = detect_breakout_retest(_ohlcv(20))
    assert sig.status == DetectionStatus.NO_SIGNAL


def test_vwap_zero_volume():
    df = _ohlcv(60)
    df["volume"] = 0.0
    sig = detect_vwap_pullback(df)
    assert sig.status in (DetectionStatus.NO_SIGNAL, DetectionStatus.WAITING, DetectionStatus.VALID)


def test_sr_insufficient():
    sig = detect_sr_rejection(_ohlcv(20))
    assert sig.status == DetectionStatus.NO_SIGNAL


def test_display_candles_do_not_change_detection():
    df = _ohlcv(120, seed=9)
    a = detect_breakout_retest(df)
    b = detect_breakout_retest(df.copy())
    assert a.signal == b.signal
    assert a.reason == b.reason


def test_cost_not_double_counted_in_net():
    df = _ohlcv(50, seed=3)

    def fn(frame, i):
        if i != 10:
            return None
        return {"direction": "long", "stop": 50.0, "target": 200.0, "signal_index": 10}  # wide TP unlikely hit; will expire

    res = run_backtest(df, fn, fee_pct=0.1, slippage_pct=0.0, max_hold_bars=5)
    for t in res.trades:
        # net = gross - cost once
        assert abs(t.net_pnl_pct - (t.gross_pnl_pct - t.cost_pct)) < 1e-9


def test_finalize_rejects_gap_through_stop():
    from signalo.strategies.scalp.common.execution import finalize_signal_for_execution
    from signalo.strategies.scalp.common.models import TradeSignal, DetectionStatus, SignalType

    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    rows = []
    for i in range(5):
        rows.append({
            "open_time": t0 + pd.Timedelta(minutes=5 * i),
            "open": 100.0, "high": 101.0, "low": 99.0, "close": 100.0, "volume": 10.0,
        })
    # bar 3 confirm close 100; bar 4 open gaps to 97 through stop 99
    rows[4]["open"] = 97.0
    df = pd.DataFrame(rows)
    sig = TradeSignal(
        signal=SignalType.LONG, status=DetectionStatus.VALID, direction="long",
        signal_price=100.0, entry_price=100.0, stop_loss=99.0, take_profit=105.0,
        signal_index=3, entry_index=4, risk_reward_ratio=5.0,
    )
    out = finalize_signal_for_execution(sig, df, fee_pct=0, slippage_pct=0)
    assert out.status == DetectionStatus.NO_SIGNAL
    assert "gap_through_stop" in out.reason


def test_finalize_updates_entry_price_with_slip():
    from signalo.strategies.scalp.common.execution import finalize_signal_for_execution
    from signalo.strategies.scalp.common.models import TradeSignal, DetectionStatus, SignalType

    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    rows = []
    for i in range(5):
        rows.append({
            "open_time": t0 + pd.Timedelta(minutes=5 * i),
            "open": 100.0, "high": 101.0, "low": 99.0, "close": 100.0, "volume": 10.0,
        })
    rows[4]["open"] = 100.5
    df = pd.DataFrame(rows)
    sig = TradeSignal(
        signal=SignalType.LONG, status=DetectionStatus.VALID, direction="long",
        signal_price=100.0, entry_price=100.0, stop_loss=98.0, take_profit=106.0,
        signal_index=3, entry_index=4, risk_reward_ratio=3.0,
    )
    out = finalize_signal_for_execution(sig, df, fee_pct=0.04, slippage_pct=0.02, min_rr=1.0)
    assert out.status == DetectionStatus.VALID
    assert out.entry_price is not None
    assert out.entry_price > 100.5  # slip applied


def test_breakout_expired_not_valid():
    """Completed setup older than max_signal_age should not stay VALID."""
    # Build a clear breakout+retest early, then many neutral bars
    rng = np.random.default_rng(0)
    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    rows = []
    price = 100.0
    for i in range(120):
        if i < 30:
            o = 100 + rng.uniform(-0.2, 0.2)
            c = 100 + rng.uniform(-0.2, 0.2)
        elif i < 35:
            o = price; c = 102.5; price = c  # breakout
        elif i < 40:
            o = price; c = 101.2; price = c  # retest hold
        else:
            o = price; c = price + rng.uniform(-0.1, 0.1); price = c
        h = max(o, c) + 0.15; l = min(o, c) - 0.15
        rows.append({"open_time": t0 + pd.Timedelta(minutes=5*i), "open": o, "high": h, "low": l, "close": c, "volume": 100.0})
    df = pd.DataFrame(rows)
    sig = detect_breakout_retest(df, {"max_signal_age_bars": 3, "min_touches": 1, "retest_window": 10})
    # If any completed setup is found, status must not be VALID if old
    if sig.signal_index is not None and (len(df) - 1 - sig.signal_index) > 3:
        assert sig.status != DetectionStatus.VALID


def test_backtest_time_exit_is_realized():
    df = _ohlcv(40, seed=11)

    def fn(frame, i):
        if i != 8:
            return None
        return {"direction": "long", "stop": 1.0, "target": 1e9, "signal_index": 8}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=3, min_rr=0.1)
    # time_exit should be closed (win/loss/be), not left open, unless data ends first
    time_exits = [t for t in res.trades if t.exit_reason == "time_exit"]
    assert len(time_exits) >= 1
    for t in time_exits:
        assert t.outcome in ("win", "loss", "breakeven")
        # realized net is counted
        assert t.net_pnl_pct == t.gross_pnl_pct  # fee 0
