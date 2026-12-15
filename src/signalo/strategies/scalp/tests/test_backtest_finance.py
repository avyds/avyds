"""Numerical regression tests for DD, costs, lifecycle — independent of strategies."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from signalo.strategies.scalp.common.backtest import run_backtest, INITIAL_EQUITY
from signalo.strategies.scalp.common.risk import (
    apply_entry_slip,
    apply_exit_slip,
    estimate_roundtrip_fee_pct,
    apply_entry_gap,
)


def _bars(n, open_=100.0, high=101.0, low=99.0, close=100.0):
    t0 = pd.Timestamp("2024-01-01", tz="UTC")
    return pd.DataFrame([
        {
            "open_time": t0 + pd.Timedelta(minutes=5 * i),
            "open": open_, "high": high, "low": low, "close": close, "volume": 10.0,
        }
        for i in range(n)
    ])


def test_dd_first_trade_loss_not_zero():
    """Mandatory: single -0.4% net loss → DD must be > 0."""
    df = _bars(20)

    def fn(frame, i):
        if i != 2:
            return None
        # Force loss: entry ~100, stop 99.5 immediately hit
        return {"direction": "long", "stop": 99.5, "target": 110.0, "signal_index": 2}

    # Craft bar after entry to hit stop only
    df.loc[3, "open"] = 100.0
    df.loc[4, "low"] = 99.0
    df.loc[4, "high"] = 100.5
    res = run_backtest(df, fn, fee_pct=0.0, slippage_pct=0.0, max_hold_bars=10, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades >= 1
    assert res.losing_trades >= 1
    assert res.max_drawdown_pct > 0.0
    # net loss magnitude roughly (100-99.5)/100 * 100 = 0.5%
    assert res.max_drawdown_pct == pytest.approx(abs(res.net_profit_pct), rel=1e-6)


def test_dd_after_win_then_loss():
    df = _bars(30)
    # sequence controlled via signal_fn and price bars
    calls = {"n": 0}

    def fn(frame, i):
        if i == 2:
            return {"direction": "long", "stop": 98.0, "target": 104.0, "signal_index": 2}
        if i == 10:
            return {"direction": "long", "stop": 99.0, "target": 200.0, "signal_index": 10}
        return None

    df.loc[3, "open"] = 100.0
    df.loc[4, "high"] = 111.0  # hit TP
    df.loc[4, "low"] = 99.5
    df.loc[11, "open"] = 100.0
    df.loc[12, "low"] = 98.5  # hit SL
    df.loc[12, "high"] = 100.5
    res = run_backtest(df, fn, fee_pct=0.0, slippage_pct=0.0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades >= 2
    assert res.max_drawdown_pct > 0.0


def test_no_double_slip_in_net_pnl():
    """Gross uses filled prices (slip embedded); net = gross - 2*fee only."""
    df = _bars(15)
    df.loc[3, "open"] = 100.0
    df.loc[4, "high"] = 111.0
    df.loc[4, "low"] = 99.5
    fee = 0.1
    slip = 0.2

    def fn(frame, i):
        if i != 2:
            return None
        return {"direction": "long", "stop": 95.0, "target": 110.0, "signal_index": 2}

    res = run_backtest(df, fn, fee_pct=fee, slippage_pct=slip, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    entry_expected = apply_entry_slip(100.0, "long", slip)
    # TP is LIMIT: exit at target, no adverse exit slip
    exit_expected = 110.0
    gross_expected = (exit_expected - entry_expected) / entry_expected * 100.0
    net_expected = gross_expected - estimate_roundtrip_fee_pct(fee)
    assert t.entry_price == pytest.approx(entry_expected)
    assert t.exit_price == pytest.approx(exit_expected)
    assert t.gross_pnl_pct == pytest.approx(gross_expected)
    assert t.net_pnl_pct == pytest.approx(net_expected)
    assert t.fee_pct_total == pytest.approx(2 * fee)


def test_gap_reject_in_backtest():
    df = _bars(10)
    df.loc[3, "open"] = 97.0  # gaps through stop 99

    def fn(frame, i):
        if i != 2:
            return None
        return {"direction": "long", "stop": 99.0, "target": 105.0, "signal_index": 2}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.executed_trades == 0
    assert res.rejected_signals >= 1


def test_time_exit_loss_in_net_profit():
    df = _bars(20)
    # price drifts down slowly; stop far, TP far → time exit at close
    for i in range(20):
        df.loc[i, "open"] = 100 - i * 0.1
        df.loc[i, "close"] = 100 - i * 0.1 - 0.05
        df.loc[i, "high"] = 100 - i * 0.1 + 0.2
        df.loc[i, "low"] = 100 - i * 0.1 - 0.2

    def fn(frame, i):
        if i != 2:
            return None
        return {"direction": "long", "stop": 50.0, "target": 200.0, "signal_index": 2}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=3, min_rr=0.01, max_cost_pct=10.0)
    assert res.time_exits >= 1
    te = [t for t in res.trades if t.exit_reason == "time_exit"][0]
    assert te.outcome == "loss"
    assert res.net_profit_pct == pytest.approx(te.net_pnl_pct)
    assert res.max_drawdown_pct > 0


def test_open_at_end_excluded_from_net():
    df = _bars(8)

    def fn(frame, i):
        if i != 2:
            return None
        return {"direction": "long", "stop": 50.0, "target": 200.0, "signal_index": 2}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=100, min_rr=0.01, max_cost_pct=10.0)
    assert res.open_trades >= 1
    assert res.closed_trades == 0
    assert res.net_profit_pct == 0.0
    # Mark-to-market at last close; independent expected value
    t0 = res.trades[0]
    assert t0.outcome == "open"
    assert t0.exit_reason == "end_of_data"
    mark = float(df["close"].iloc[-1])
    expected_unreal = (mark - t0.entry_price) / t0.entry_price * 100.0  # fee=0
    assert t0.unrealized_pnl_pct == pytest.approx(expected_unreal)
    # realized net must stay zero
    assert res.net_profit_pct == 0.0


def test_simultaneous_sl_tp_is_loss():
    df = _bars(10)
    df.loc[3, "open"] = 100.0
    df.loc[4, "high"] = 111.0
    df.loc[4, "low"] = 95.0

    def fn(frame, i):
        if i != 2:
            return None
        return {"direction": "long", "stop": 99.0, "target": 101.0, "signal_index": 2}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    assert res.trades[0].outcome == "loss"
    assert res.trades[0].exit_reason == "stop_loss"


def test_win_rate_denominator():
    df = _bars(25)
    df.loc[3, "open"] = 100.0
    df.loc[4, "high"] = 111.0
    df.loc[4, "low"] = 99.5
    df.loc[8, "open"] = 100.0
    df.loc[9, "low"] = 95.0
    df.loc[9, "high"] = 100.5

    def fn(frame, i):
        if i == 2:
            return {"direction": "long", "stop": 95.0, "target": 110.0, "signal_index": 2}
        if i == 7:
            return {"direction": "long", "stop": 99.0, "target": 200.0, "signal_index": 7}
        return None

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == res.winning_trades + res.losing_trades + res.breakeven_trades
    if res.closed_trades:
        assert res.win_rate == pytest.approx(res.winning_trades / res.closed_trades)


def test_max_hold_exactly_at_data_end_is_time_exit():
    """Regression: entry_idx + max_hold_bars == n must be time_exit, not open."""
    n = 10
    max_hold = 3
    df = _bars(n)
    # signal at 5 → entry at 6; window bars 6,7,8 → hold_end_exclusive=9; n=10 so window complete
    # wait: entry 6 + 3 = 9 <= 10 → time_exit at 8
    # For exact boundary entry_idx + max_hold == n:
    # entry at n - max_hold = 7; signal at 6
    signal_i = n - max_hold - 1  # 6
    entry_i = signal_i + 1       # 7
    assert entry_i + max_hold == n

    def fn(frame, i):
        if i != signal_i:
            return None
        return {"direction": "long", "stop": 50.0, "target": 200.0, "signal_index": signal_i}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=max_hold, min_rr=0.01, max_cost_pct=10.0)
    assert res.executed_trades == 1
    t = res.trades[0]
    assert t.outcome != "open", f"should not be open, got {t.outcome} reason={t.exit_reason}"
    assert t.exit_reason == "time_exit"
    assert t.exit_index == entry_i + max_hold - 1
    assert t.bars_held == max_hold
    # realized PnL counted
    assert res.closed_trades == 1
    assert res.open_trades == 0


def test_data_ends_before_max_hold_is_open():
    """If data ends mid-window, trade stays open."""
    n = 8
    max_hold = 10  # longer than remaining data
    df = _bars(n)

    def fn(frame, i):
        if i != 2:
            return None
        return {"direction": "long", "stop": 50.0, "target": 200.0, "signal_index": 2}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=max_hold, min_rr=0.01, max_cost_pct=10.0)
    assert res.open_trades == 1
    assert res.closed_trades == 0
    assert res.trades[0].exit_reason == "end_of_data"
    assert res.net_profit_pct == 0.0  # unrealized only


def test_cost_non_fake_trade_must_execute():
    """Non-formal: at least one trade must open and close with non-zero fee and slip;
    expected net computed independently of production formula path mix-ups."""
    df = _bars(20)
    # flat then TP hit
    for i in range(20):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[5, "high"] = 112.0  # hit TP after entry at 4

    fee = 0.05
    slip = 0.1

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 95.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(
        df, fn, fee_pct=fee, slippage_pct=slip,
        max_hold_bars=8, min_rr=0.5, max_cost_pct=10.0,
    )
    assert res.executed_trades >= 1, "test invalid if no trade executed"
    assert res.closed_trades >= 1, "test invalid if no trade closed"
    t = res.trades[0]
    assert t.exit_reason == "take_profit"

    # Independent expected values (TP = LIMIT → no exit slip)
    entry_fill = 100.0 * (1.0 + slip / 100.0)
    exit_fill = 110.0
    gross = (exit_fill - entry_fill) / entry_fill * 100.0
    net = gross - 2.0 * fee

    assert t.entry_price == pytest.approx(entry_fill)
    assert t.exit_price == pytest.approx(exit_fill)
    assert t.gross_pnl_pct == pytest.approx(gross)
    assert t.net_pnl_pct == pytest.approx(net)
    assert t.fee_pct_total == pytest.approx(2.0 * fee)
    assert abs(t.net_pnl_pct - (t.gross_pnl_pct - t.fee_pct_total)) < 1e-9


def test_short_pnl_independent():
    df = _bars(15)
    for i in range(15):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[5, "low"] = 90.0  # hit short TP at 92

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "short", "stop": 105.0, "target": 92.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0.0, slippage_pct=0.0, max_hold_bars=8, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.direction == "short"
    assert t.outcome == "win"
    # entry 100, exit 92 → gross (100-92)/100*100 = 8
    assert t.gross_pnl_pct == pytest.approx(8.0)


def test_long_gap_through_stop_fills_at_open():
    """LONG stop-market: open below stop → fill at open (worse), then slip once."""
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    # entry at bar 4 open 100; bar 5 gaps to 97 (stop was 99)
    df.loc[4, "open"] = 100.0
    df.loc[5, "open"] = 97.0
    df.loc[5, "high"] = 97.5
    df.loc[5, "low"] = 96.5
    df.loc[5, "close"] = 97.0
    fee, slip = 0.0, 0.1

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 99.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=fee, slippage_pct=slip, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_reason == "stop_loss"
    # raw fill = open 97; exit slip long sells lower
    from signalo.strategies.scalp.common.risk import apply_exit_slip
    expected_exit = apply_exit_slip(97.0, "long", slip)
    assert t.exit_price == pytest.approx(expected_exit)
    # loss worse than stop at 99
    assert t.exit_price < 99.0
    entry = t.entry_price
    expected_gross = (expected_exit - entry) / entry * 100.0
    assert t.gross_pnl_pct == pytest.approx(expected_gross)
    assert t.net_pnl_pct == pytest.approx(expected_gross - 2 * fee)


def test_long_normal_stop_fills_at_stop():
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    # open above stop, low touches stop
    df.loc[5, "open"] = 100.0
    df.loc[5, "low"] = 98.5
    df.loc[5, "high"] = 100.2
    slip = 0.0

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 99.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=slip, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_price == pytest.approx(99.0)


def test_short_gap_through_stop_fills_at_open():
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    # short stop 101; gap open at 103
    df.loc[5, "open"] = 103.0
    df.loc[5, "high"] = 103.5
    df.loc[5, "low"] = 102.5
    slip = 0.1

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "short", "stop": 101.0, "target": 90.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=slip, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_reason == "stop_loss"
    from signalo.strategies.scalp.common.risk import apply_exit_slip
    expected_exit = apply_exit_slip(103.0, "short", slip)
    assert t.exit_price == pytest.approx(expected_exit)
    assert t.exit_price > 101.0  # worse than planned stop


def test_stop_market_fill_helper_unit():
    from signalo.strategies.scalp.common.risk import stop_market_fill_price
    # long gap
    assert stop_market_fill_price("long", 99.0, 97.0, 98.0, 96.0) == 97.0
    # long normal touch
    assert stop_market_fill_price("long", 99.0, 100.0, 100.5, 98.5) == 99.0
    # long not touched
    assert stop_market_fill_price("long", 99.0, 100.0, 101.0, 99.5) is None
    # short gap
    assert stop_market_fill_price("short", 101.0, 103.0, 104.0, 102.0) == 103.0
    # short normal
    assert stop_market_fill_price("short", 101.0, 100.0, 101.5, 99.5) == 101.0


def test_tp_limit_no_adverse_slip_long():
    """LONG TP is a limit: exit must be >= target; slip must not push below."""
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    df.loc[5, "high"] = 111.0  # touches target 110
    df.loc[5, "low"] = 99.5
    slip = 0.5  # would have worsened exit if applied

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 95.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0.0, slippage_pct=slip, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_reason == "take_profit"
    assert t.exit_price >= 110.0 - 1e-9  # never worse than limit
    assert t.exit_price == pytest.approx(110.0)


def test_tp_limit_gap_better_long():
    """LONG gap open above target → fill at open (better than limit)."""
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    df.loc[5, "open"] = 112.0
    df.loc[5, "high"] = 113.0
    df.loc[5, "low"] = 111.5

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 95.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0.5, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_reason == "take_profit"
    assert t.exit_price == pytest.approx(112.0)  # better fill, no adverse slip


def test_tp_limit_no_adverse_slip_short():
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    df.loc[5, "low"] = 89.0
    df.loc[5, "high"] = 100.2

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "short", "stop": 105.0, "target": 90.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0.5, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_reason == "take_profit"
    assert t.exit_price <= 90.0 + 1e-9
    assert t.exit_price == pytest.approx(90.0)


def test_profit_factor_from_gross_not_outcome():
    """Trade with positive gross but negative net (fees) must count in gross profit, not loss."""
    # Build two closed trades via controlled signals
    df = _bars(30)
    for i in range(30):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.3
        df.loc[i, "low"] = 99.7
        df.loc[i, "close"] = 100.0
    # Trade 1: small TP so gross positive but fees can flip net
    df.loc[4, "open"] = 100.0
    df.loc[5, "high"] = 100.25  # target 100.2
    df.loc[5, "low"] = 99.8
    # Trade 2: clear loss
    df.loc[12, "open"] = 100.0
    df.loc[13, "low"] = 98.0
    df.loc[13, "high"] = 100.2

    fee = 0.15  # high enough that small TP becomes net loss
    calls = {"n": 0}

    def fn(frame, i):
        if i == 3:
            return {"direction": "long", "stop": 95.0, "target": 100.2, "signal_index": 3}
        if i == 11:
            return {"direction": "long", "stop": 99.0, "target": 110.0, "signal_index": 11}
        return None

    res = run_backtest(df, fn, fee_pct=fee, slippage_pct=0.0, max_hold_bars=5, min_rr=0.01, max_cost_pct=10.0)
    assert res.closed_trades >= 2
    # Independent PF: sum positive gross / abs(sum negative gross)
    closed = [t for t in res.trades if t.outcome in ("win", "loss", "breakeven")]
    gp = sum(t.gross_pnl_pct for t in closed if t.gross_pnl_pct > 0)
    gl = abs(sum(t.gross_pnl_pct for t in closed if t.gross_pnl_pct < 0))
    if gl > 0:
        expected_pf = gp / gl
        assert res.profit_factor == pytest.approx(expected_pf)
    # Ensure we actually have a trade with gross>0 and net<0
    mixed = [t for t in closed if t.gross_pnl_pct > 0 and t.net_pnl_pct < 0]
    assert len(mixed) >= 1, "scenario must include gross+/net- trade"
    # That trade must NOT be counted in gross_loss
    assert res.gross_loss_pct == pytest.approx(gl)


def test_profit_factor_no_losses_is_null():
    df = _bars(15)
    for i in range(15):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    df.loc[5, "high"] = 112.0

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 95.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    assert res.gross_loss_pct == 0.0
    assert res.profit_factor is None  # undefined, not inf


def test_tp_gross_positive_net_negative_is_loss():
    """TP exit_reason stays take_profit, but high fees → net loss → outcome=loss."""
    df = _bars(15)
    for i in range(15):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.3
        df.loc[i, "low"] = 99.7
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    df.loc[5, "high"] = 100.25  # target 100.2 → small gross
    df.loc[5, "low"] = 99.8
    fee = 0.2  # 0.4 roundtrip > ~0.2% gross

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 95.0, "target": 100.2, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=fee, slippage_pct=0.0, max_hold_bars=5, min_rr=0.01, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_reason == "take_profit"  # reason independent of financial result
    assert t.gross_pnl_pct > 0
    assert t.net_pnl_pct < 0
    assert t.outcome == "loss"
    assert res.losing_trades == 1
    assert res.winning_trades == 0
    assert res.win_rate == pytest.approx(0.0)


def test_tp_gross_and_net_positive_is_win():
    df = _bars(15)
    for i in range(15):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    df.loc[5, "high"] = 112.0

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 95.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0.04, slippage_pct=0.0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    t = res.trades[0]
    assert t.exit_reason == "take_profit"
    assert t.gross_pnl_pct > 0
    assert t.net_pnl_pct > 0
    assert t.outcome == "win"


def test_sl_gross_and_net_negative_is_loss():
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    df.loc[5, "low"] = 98.5

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 99.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0.04, slippage_pct=0.0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    t = res.trades[0]
    assert t.exit_reason == "stop_loss"
    assert t.gross_pnl_pct < 0
    assert t.net_pnl_pct < 0
    assert t.outcome == "loss"


def test_classify_outcome_helper():
    from signalo.strategies.scalp.common.backtest import classify_outcome, OUTCOME_TOLERANCE
    assert classify_outcome(0.01) == "win"
    assert classify_outcome(-0.01) == "loss"
    assert classify_outcome(0.0) == "breakeven"
    assert classify_outcome(OUTCOME_TOLERANCE / 2) == "breakeven"


def test_long_gap_open_above_tp_takes_tp_not_sl():
    """Open gaps above TP while low also tags SL → TP wins (favorable gap)."""
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    # bar 5: open above TP 110, but low goes to 98 (would hit SL 99)
    df.loc[5, "open"] = 112.0
    df.loc[5, "high"] = 113.0
    df.loc[5, "low"] = 98.0
    df.loc[5, "close"] = 111.0

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 99.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_reason == "take_profit"
    assert t.exit_price == pytest.approx(112.0)


def test_long_gap_open_below_sl_takes_sl():
    df = _bars(12)
    for i in range(12):
        df.loc[i, "open"] = 100.0
        df.loc[i, "high"] = 100.5
        df.loc[i, "low"] = 99.5
        df.loc[i, "close"] = 100.0
    df.loc[4, "open"] = 100.0
    df.loc[5, "open"] = 97.0
    df.loc[5, "high"] = 111.0  # also tags TP
    df.loc[5, "low"] = 96.0

    def fn(frame, i):
        if i != 3:
            return None
        return {"direction": "long", "stop": 99.0, "target": 110.0, "signal_index": 3}

    res = run_backtest(df, fn, fee_pct=0, slippage_pct=0, max_hold_bars=5, min_rr=0.5, max_cost_pct=10.0)
    assert res.closed_trades == 1
    t = res.trades[0]
    assert t.exit_reason == "stop_loss"
    assert t.exit_price == pytest.approx(97.0)
