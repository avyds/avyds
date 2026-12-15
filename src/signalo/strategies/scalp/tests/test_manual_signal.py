from __future__ import annotations

import json

import pandas as pd

from signalo.strategies.scalp.common.manual_signal import (
    ACTIONABLE,
    PREPARATION,
    STALE,
    classify_manual_signal,
    strategy_entry_reference,
)
from signalo.strategies.scalp.common.models import DetectionStatus, SignalType, TradeSignal
from signalo.strategies.scalp.common.output import build_output_bundle


def _frame(current=100.05, high=100.10, low=99.95):
    t0 = pd.Timestamp("2026-11-07 10:45:00", tz="UTC")
    df = pd.DataFrame([
        {"open_time": t0, "open": 99.8, "high": 100.0, "low": 99.7, "close": 99.9, "volume": 10.0},
        {"open_time": t0 + pd.Timedelta(minutes=5), "open": 100.0, "high": high, "low": low, "close": current, "volume": 11.0},
    ])
    df.attrs["open_candle_included"] = True
    return df


def _valid_signal(**kwargs):
    values = dict(
        signal=SignalType.LONG,
        status=DetectionStatus.VALID,
        direction="long",
        signal_price=99.9,
        entry_price=100.0,
        stop_loss=99.0,
        take_profit=103.0,
        signal_index=0,
        entry_index=1,
        estimated_cost_pct=0.12,
        strategy_params={"retest_tolerance_atr": 0.55, "min_rr": 1.0},
        indicators={"atr_at_confirm": 0.5, "level_price": 99.85},
    )
    values.update(kwargs)
    return TradeSignal(**values)


def test_breakout_entry_reference_comes_from_model_or_retest_level_not_last_price():
    pending = TradeSignal(
        signal=SignalType.SHORT,
        status=DetectionStatus.PENDING_ENTRY,
        direction="short",
        signal_price=100.05,
        entry_price=100.05,  # detector's provisional fallback must not be treated as an executable fill
        signal_index=1,
        entry_index=None,
        related_levels=[{"price": 99.85, "level_type": "support"}],
        indicators={"level_price": 99.85},
    )
    ref, kind = strategy_entry_reference("breakout_retest", pending)
    assert ref == 99.85
    assert kind == "breakout_retest_level"
    state = classify_manual_signal(_frame(), pending, "breakout_retest")
    assert state["classification"] == PREPARATION
    assert state["entry_reference_price"] != state["current_price"]


def test_vwap_and_sr_entry_reference_follow_their_strategy_levels():
    vwap = TradeSignal(status=DetectionStatus.WAITING, direction="long", indicators={"vwap": 99.7})
    assert strategy_entry_reference("vwap_pullback", vwap) == (99.7, "session_vwap")
    sr = TradeSignal(
        status=DetectionStatus.WAITING,
        direction="long",
        related_levels=[{"price": 98.0, "level_type": "resistance"}, {"price": 99.6, "level_type": "support"}],
    )
    assert strategy_entry_reference("support_resistance_rejection", sr) == (99.6, "support_rejection_level")


def test_no_signal_never_promotes_a_generic_support_level_to_entry():
    no_signal = TradeSignal(
        signal=SignalType.NO_SIGNAL,
        status=DetectionStatus.NO_SIGNAL,
        related_levels=[{"price": 99.85, "level_type": "support"}],
    )
    assert strategy_entry_reference("breakout_retest", no_signal) == (None, None)
    assert classify_manual_signal(_frame(), no_signal, "breakout_retest")["entry_reference_price"] is None


def test_fresh_valid_setup_is_actionable_only_inside_strategy_tolerance():
    state = classify_manual_signal(_frame(), _valid_signal(), "breakout_retest")
    assert state["classification"] == ACTIONABLE
    assert state["is_actionable"] is True
    assert state["entry_reference_price"] == 100.0
    assert state["entry_zone_low"] == 99.725
    assert state["entry_zone_high"] == 100.275
    assert state["remaining_rr_at_current_price"] > 1.0


def test_signal_outside_strategy_tolerance_is_stale_not_chased():
    state = classify_manual_signal(_frame(current=101.0, high=101.1, low=100.0), _valid_signal(), "breakout_retest")
    assert state["classification"] == STALE
    assert state["reason"] == "current_price_outside_strategy_entry_tolerance"
    assert state["is_actionable"] is False


def test_live_bar_that_touched_target_is_not_actionable():
    state = classify_manual_signal(_frame(current=100.8, high=103.1, low=99.95), _valid_signal(), "breakout_retest")
    assert state["classification"] == STALE
    assert state["reason"] == "live_bar_already_touched_tp_or_sl"


def test_output_bundle_serializes_signal_classification_and_both_reference_prices(tmp_path):
    df = _frame()
    sig = TradeSignal(
        signal=SignalType.WAIT,
        status=DetectionStatus.WAITING,
        direction="long",
        signal_index=0,
        signal_price=99.9,
        related_levels=[{"price": 99.85, "level_type": "support"}],
        indicators={"level_price": 99.85},
    )
    result = build_output_bundle(
        df=df,
        signal=sig,
        symbol="BTCUSDT",
        timeframe="5m",
        strategy_name="breakout_retest",
        strategy_version="test",
        analysis_candles=1,
        chart_candles=2,
        data_source="test",
        output_dir=tmp_path,
    )
    payload = json.loads(open(result["json_path"], encoding="utf-8").read())
    assert payload["manual_signal"]["classification"] == PREPARATION
    assert payload["manual_signal"]["current_price"] == 100.05
    assert payload["manual_signal"]["entry_reference_price"] == 99.85
    assert payload["signal"]["is_actionable"] is False
    csv = pd.read_csv(result["csv_path"])
    assert csv["manual_signal_type"].iloc[-1] == PREPARATION
    assert csv["current_price"].iloc[-1] == 100.05
    assert csv["entry_reference_price"].iloc[-1] == 99.85
    assert pd.io.common.file_exists(result["chart_path"])


def test_pending_provisional_last_price_is_not_serialized_as_executable_entry(tmp_path):
    df = _frame()
    sig = TradeSignal(
        signal=SignalType.LONG,
        status=DetectionStatus.PENDING_ENTRY,
        direction="long",
        signal_index=1,
        signal_price=100.05,
        entry_price=100.05,
        entry_index=None,
        related_levels=[{"price": 99.85, "level_type": "support"}],
        indicators={"level_price": 99.85},
    )
    result = build_output_bundle(
        df=df,
        signal=sig,
        symbol="BTCUSDT",
        timeframe="5m",
        strategy_name="breakout_retest",
        strategy_version="test",
        analysis_candles=1,
        chart_candles=2,
        data_source="test",
        output_dir=tmp_path,
    )
    payload = json.loads(open(result["json_path"], encoding="utf-8").read())
    assert payload["signal"]["entry_price"] is None
    assert payload["signal"]["is_actionable"] is False
    assert payload["manual_signal"]["classification"] == PREPARATION
