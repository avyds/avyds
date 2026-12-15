"""Pure, in-memory strategy execution for the SaaS worker.

The legacy strategy packages are allowed to render PNG/JSON artifacts for the
CLI.  The worker path must not write files, so this module calls the analytical
functions directly and returns a normalized report plus chart overlays.  It
never imports matplotlib or Pillow on the happy path.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import pandas as pd

from signalo.core.strategy_catalog import get_strategy
from signalo.core.timeframe_registry import next_higher_timeframe, normalize_timeframe


def _concat_safe(frame: pd.DataFrame | None) -> pd.DataFrame | None:
    """Drop non-scalar attrs before strategies call pandas.concat.

    pandas compares ``DataFrame.attrs`` during concat finalization. A nested
    DataFrame/array value makes that comparison raise "The truth value of a
    DataFrame is ambiguous", so strategy engines must never receive such
    metadata even if an upstream caller attached it.
    """
    if frame is None or not frame.attrs:
        return frame
    if all(pd.api.types.is_scalar(value) for value in frame.attrs.values()):
        return frame
    cleaned = frame.copy()
    cleaned.attrs = {
        key: value
        for key, value in frame.attrs.items()
        if pd.api.types.is_scalar(value)
    }
    return cleaned


@dataclass
class StrategyRun:
    strategy: dict[str, Any]
    family: str
    preset: str
    report: dict[str, Any]
    df: pd.DataFrame
    data_source: str
    news_mode: str = "off"
    warnings: list[str] = field(default_factory=list)


def _plain(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(key): _plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(item) for item in value]
    if isinstance(value, pd.Timestamp):
        return value.isoformat()
    try:
        import numpy as np

        if isinstance(value, np.generic):
            return value.item()
    except Exception:
        pass
    return value


def _current_price(df: pd.DataFrame) -> float:
    return float(df["close"].astype(float).iloc[-1])


def _technicalview(run: StrategyRun, timeframe: str, use_ml: bool) -> None:
    from signalo.strategies.technicalview.chart import _detect_context

    df = run.df
    symbol = str(run.report.get("symbol") or "")
    context_frame = df.copy()
    context_frame.attrs = {}
    context = _detect_context(context_frame, timeframe)
    prediction: dict[str, Any]
    if use_ml and len(df) >= 80:
        from signalo.strategies.market_predictor.engine import PredictionEngine, PredictionRequest

        prediction = PredictionEngine().predict(
            PredictionRequest(
                symbol=symbol,
                timeframe=timeframe,
                analysis_type="combined",
                candle_count=len(df),
                market_type=str(run.report.get("market") or "crypto"),
                news_mode=run.news_mode,
                risk_profile="medium",
                capital=0.0,
            ),
            dataframe=df,
        )
        prediction["data_source"] = run.data_source
    else:
        current = _current_price(df)
        prediction = {
            "status": "DISABLED",
            "direction": "NO TRADE",
            "confidence": 0.0,
            "prediction": {
                "candle_1": {"direction": "NEUTRAL", "close": current},
                "candle_2": {"direction": "NEUTRAL", "close": current},
            },
            "disabled": True,
            "data_source": run.data_source,
        }

    structure_direction = context.get("direction", "MIXED / NEUTRAL")
    prediction_direction = str(prediction.get("direction") or "NO TRADE")
    structure_side = (
        "LONG" if structure_direction == "BULLISH"
        else "SHORT" if structure_direction == "BEARISH"
        else "NEUTRAL"
    )
    direction = structure_side if structure_side != "NEUTRAL" else prediction_direction
    if direction not in {"LONG", "SHORT"}:
        direction = "NO TRADE"
    prediction["structure_reconciliation"] = {
        "structure_direction": structure_side,
        "prediction_direction": prediction_direction,
        "status": (
            "AGREE" if structure_side == prediction_direction
            else "CONFLICT" if structure_side != "NEUTRAL" and prediction_direction in {"LONG", "SHORT"}
            else "PARTIAL"
        ),
    }
    current = _current_price(df)
    first = (prediction.get("prediction") or {}).get("candle_1") or {}
    target = float(first.get("close") or current)
    run.report.update({
        "direction": direction,
        "movement_direction": direction,
        "status": "READY" if direction in {"LONG", "SHORT"} else "NO TRADE",
        "setup_state": "VALIDATED" if direction in {"LONG", "SHORT"} else "INVALID",
        "analysis_direction": structure_direction,
        "analysis_direction_score": context.get("direction_score"),
        "analysis_direction_reasons": context.get("direction_reasons", []),
        "structure": context.get("structure"),
        "levels": context.get("levels"),
        "historical_support_resistance_levels": context.get("levels"),
        "support_resistance_validation": context.get("levels_validation"),
        "swing_highs": context.get("swing_highs", []),
        "swing_lows": context.get("swing_lows", []),
        "swing_points": context.get("swing_points"),
        "leg": context.get("leg"),
        "legs": context.get("legs", []),
        "leg_count": context.get("leg_count", 0),
        "channel": context.get("channel"),
        "channel_validation": context.get("channel_validation"),
        "flag": context.get("flag"),
        "flag_validation": context.get("flag_validation"),
        "order_block": context.get("order_block"),
        "secondary_order_block": context.get("secondary_order_block"),
        "newpredictor": prediction,
        "prediction": first,
        "current_price": current,
        "target_price": target,
        "candles_used": len(df),
    })


def _candlepattern(run: StrategyRun, timeframe: str, use_ml: bool, fast: bool) -> None:
    from signalo.strategies.candlepattern.pipeline import analyze_candlepattern

    df = run.df
    symbol = str(run.report.get("symbol") or "")
    analysis = analyze_candlepattern(df, symbol, timeframe, use_ml=use_ml, fast=fast,
                                     news_mode=run.news_mode)
    patterns = analysis["patterns"]
    summary = analysis["signal_summary"]
    consensus = str(summary.get("consensus_direction") or "none").lower()
    direction = "LONG" if consensus == "bullish" else "SHORT" if consensus == "bearish" else "NO TRADE"
    ai = analysis["newpredictor"]
    run.warnings.extend(analysis.get("warnings") or [])
    run.report.update({
        "direction": direction,
        "movement_direction": direction,
        "status": "READY" if direction != "NO TRADE" else "NO TRADE",
        "setup_state": "CONFIRMED" if direction != "NO TRADE" else "NO_SIGNAL",
        "patterns": patterns,
        "signal_summary": summary,
        "newpredictor": ai,
        "prediction": (ai.get("raw") or {}).get("prediction") if isinstance(ai.get("raw"), dict) else None,
        "current_price": _current_price(df),
        "target_price": float(ai.get("close") or _current_price(df)),
        "candles_used": len(df),
    })


def _scalp(run: StrategyRun, timeframe: str, preset: str) -> None:
    from signalo.strategies.scalp.common.execution import finalize_signal_for_execution
    from signalo.strategies.scalp.common.manual_signal import classify_manual_signal

    strategy_name = str(run.strategy.get("strategy") or run.strategy["id"])
    detector_module = {
        "vwap_pullback": "signalo.strategies.scalp.vwap_pullback.detector",
        "breakout_retest": "signalo.strategies.scalp.breakout_retest.detector",
        "support_resistance_rejection": "signalo.strategies.scalp.support_resistance_rejection.detector",
    }[strategy_name]
    detector = __import__(detector_module, fromlist=["detect_vwap_pullback", "detect_breakout_retest", "detect_sr_rejection"])
    function_name = {
        "vwap_pullback": "detect_vwap_pullback",
        "breakout_retest": "detect_breakout_retest",
        "support_resistance_rejection": "detect_sr_rejection",
    }[strategy_name]
    signal = getattr(detector, function_name)(run.df, preset=preset)
    params = signal.strategy_params or {}
    min_rr = float(params.get("min_rr", 1.2))
    signal = finalize_signal_for_execution(signal, run.df, min_rr=min_rr, max_cost_pct=0.15)
    manual = classify_manual_signal(run.df, signal, strategy_name)
    signal_dict = signal.to_dict()
    status = str(signal_dict.get("status") or "NO_SIGNAL")
    direction_raw = str(signal_dict.get("direction") or "").upper()
    direction = direction_raw if direction_raw in {"LONG", "SHORT"} else "NO TRADE"
    actionable = bool(manual.get("is_actionable"))
    run.warnings.extend(str(item) for item in (signal_dict.get("warnings") or []))
    run.report.update({
        "direction": direction,
        "movement_direction": direction,
        "status": "READY" if actionable else status,
        "setup_state": str(manual.get("classification") or status),
        "signal": signal_dict,
        "manual_signal": manual,
        "levels": signal_dict.get("related_levels") or [],
        "current_price": manual.get("current_price") or _current_price(run.df),
        "target_price": signal_dict.get("take_profit") or _current_price(run.df),
        "entry": signal_dict.get("entry_price"),
        "stop_loss": signal_dict.get("stop_loss"),
        "take_profit": signal_dict.get("take_profit"),
        "take_profit_2": signal_dict.get("take_profit_2"),
        "risk_reward": signal_dict.get("risk_reward_ratio"),
        "confidence": signal_dict.get("confidence_score"),
        "signal_index": signal_dict.get("signal_index"),
        "entry_index": signal_dict.get("entry_index"),
        "candles_used": len(run.df),
    })
    if strategy_name == "vwap_pullback":
        from signalo.strategies.scalp.common.indicators import vwap_session

        vwap = vwap_session(run.df)
        run.report["vwap"] = [float(v) if pd.notna(v) else None for v in vwap.to_numpy()]


def _alireza(run: StrategyRun, timeframe: str, preset: str, htf_df: pd.DataFrame | None) -> None:
    from signalo.strategies.alirezastrategy.core import PRESET_CONFIG
    from signalo.strategies.alirezastrategy.strategy_rules import (
        build_leg_fibonacci_chart,
        build_rule_setup,
        closed_candles_only,
        detect_active_custom_order_block,
        detect_htf_trend,
        golden_fibonacci_band,
        invalidate_setup,
        resample_ohlcv,
    )

    df = run.df
    symbol = str(run.report.get("symbol") or "")
    htf_name = next_higher_timeframe(normalize_timeframe(timeframe))
    if htf_df is None or htf_df.empty:
        resample_frame = df.copy()
        resample_frame.attrs = {}
        htf_df = closed_candles_only(resample_ohlcv(resample_frame, htf_name), htf_name)
    config = {**PRESET_CONFIG[preset], **(run.strategy.get("strategy_config") or {})}
    setup = build_rule_setup(df, symbol, htf_name, timeframe, htf_df, config, None, None)
    current = _current_price(df)
    if setup.get("valid"):
        setup = invalidate_setup(setup, current)
    leg = setup.get("leg") or {}
    anchor_validation = setup.get("leg_anchor_validation") or {}
    htf_context = setup.get("htf_context") or detect_htf_trend(htf_df)
    fib_items = setup.get("fibonacci") or []
    fib_for_chart: dict[str, Any] = {}
    if setup.get("valid") and fib_items and leg.get("direction") in {"BULLISH", "BEARISH"}:
        try:
            fib_chart = build_leg_fibonacci_chart(leg, leg["direction"])
            fib_for_chart = {
                "direction": fib_chart["direction"],
                "anchor": fib_chart["anchor"],
                "levels": fib_chart["levels"],
            }
        except Exception:
            fib_for_chart = {}
    golden = golden_fibonacci_band((fib_for_chart or {}).get("levels") or fib_items)
    order_block = None
    display_ob = detect_active_custom_order_block(df, config, lookback=len(df))
    if display_ob:
        order_block = {
            "type": display_ob.get("type"),
            "label": display_ob.get("label"),
            "index": display_ob.get("index"),
            "time": display_ob.get("timestamp"),
            "bottom": display_ob.get("low"),
            "top": display_ob.get("high"),
            "side": display_ob.get("direction"),
            "active": True,
        }
    direction = (
        "LONG" if setup.get("valid") and leg.get("direction") == "BULLISH"
        else "SHORT" if setup.get("valid") and leg.get("direction") == "BEARISH"
        else "NO TRADE"
    )
    entries = setup.get("entries") or []
    first_entry = next(
        (float(item["price"]) for item in entries if isinstance(item, dict) and item.get("price") is not None),
        None,
    )
    run.warnings.extend(str(item) for item in (setup.get("advisory_warnings") or []))
    run.warnings.extend(str(item) for item in (run.report.get("warnings") or []))
    run.report.update({
        "direction": direction,
        "movement_direction": direction,
        "status": "READY" if setup.get("valid") and setup.get("setup_state") == "VALIDATED" else "NO TRADE",
        "setup_state": setup.get("setup_state", "INVALID"),
        "higher_timeframe": htf_name,
        "htf_context": htf_context,
        "htf_direction": htf_context.get("direction", "UNAVAILABLE"),
        "trend": htf_context.get("trend", "UNKNOWN"),
        "leg": leg,
        "leg_anchor_validation": anchor_validation,
        "leg_qualification": setup.get("leg_qualification"),
        "fibonacci": {"levels": fib_items, "anchor": setup.get("fibonacci_context")},
        "fibonacci_for_chart": fib_for_chart,
        "golden_fib_zone": golden,
        "order_block": order_block,
        "entries": entries,
        "orders": setup.get("orders") or [],
        "stop_loss": setup.get("stop_loss"),
        "targets": [],
        "entry": first_entry,
        "risk_reward": setup.get("rr1"),
        "current_price": current,
        "target_price": float(first_entry or current),
        "candles_used": len(df),
        "preset": preset,
    })

def build_chart_overlay(run, *, timeframe=None, series_limit=300):
    """Structured chart overlay for a pure strategy run (see strategy_result_builder)."""
    from signalo.strategy_result_builder import build_chart_overlay as _build

    return _build(run, timeframe=timeframe, series_limit=series_limit)



def run_strategy(
    strategy_id: str,
    df: pd.DataFrame,
    *,
    timeframe: str | None = None,
    market: str = "crypto",
    symbol: str = "",
    data_source: str = "unknown",
    htf_df: pd.DataFrame | None = None,
    news_mode: str = "off",
) -> StrategyRun:
    """Run one catalog strategy on already-loaded candles without file writes."""
    strategy = get_strategy(strategy_id)
    timeframe = normalize_timeframe(timeframe or str(strategy["default_timeframe"]))
    df = _concat_safe(df)
    htf_df = _concat_safe(htf_df)
    run = StrategyRun(
        strategy=strategy,
        family=str(strategy["family"]),
        preset=str(strategy["preset"]),
        report={
            "symbol": str(symbol or df.attrs.get("symbol") or ""),
            "timeframe": timeframe,
            "market": market,
            "data_source": data_source,
            "model": strategy_id,
            "strategy_name": strategy["name"],
            "strategy_family": strategy["family"],
            "chart_profile": strategy.get("chart_profile", "full"),
            "preset": strategy["preset"],
            "warnings": [],
        },
        df=df,
        data_source=data_source,
        news_mode=news_mode,
    )
    family = run.family
    preset = run.preset
    if family == "technicalview":
        _technicalview(run, timeframe, bool(strategy.get("use_ml")))
    elif family == "candlepattern":
        _candlepattern(run, timeframe, bool(strategy.get("use_ml")), preset == "fast")
    elif family == "scalp":
        _scalp(run, timeframe, preset)
    elif family == "alirezastrategy":
        _alireza(run, timeframe, preset, htf_df)
    else:
        raise ValueError(f"UNSUPPORTED_STRATEGY_FAMILY:{family}")
    run.report["warnings"] = list(dict.fromkeys(run.warnings))
    return run
