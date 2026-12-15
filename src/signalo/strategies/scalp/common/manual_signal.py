"""Manual-entry classification and strategy-derived entry references.

This module never invents an entry from the latest price. It uses the strategy's
modelled next-bar open when available, otherwise the setup's own structural level.
A signal is actionable only while fresh, inside its strategy-derived tolerance,
and before its live bar has touched either risk boundary.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import pandas as pd


PREPARATION = "PREPARATION"
ACTIONABLE = "ACTIONABLE"
STALE = "STALE_NOT_ACTIONABLE"
NO_SETUP = "NO_SETUP"


def _value(v: Any) -> Any:
    return v.value if hasattr(v, "value") else v


def _finite_float(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if pd.notna(f) else None


def strategy_entry_reference(strategy_name: str, signal) -> tuple[float | None, str | None]:
    """Return a strategy-derived level to watch, never defaulting to current price."""
    # A next-bar open is the detectors' explicit execution model. Only use it
    # where an entry bar is actually known; pending fallback prices are not fills.
    status = _value(getattr(signal, "status", None))
    if status in ("NO_SIGNAL", "INVALID"):
        return None, None
    if status == "VALID" and getattr(signal, "entry_index", None) is not None:
        px = _finite_float(getattr(signal, "entry_price", None))
        if px is not None:
            return px, "modelled_next_bar_open"

    indicators = getattr(signal, "indicators", None) or {}
    levels = getattr(signal, "related_levels", None) or []
    name = str(strategy_name or "").lower()

    if "breakout_retest" in name:
        level = _finite_float(indicators.get("level_price"))
        if level is None and levels:
            level = _finite_float(levels[0].get("price"))
        return level, "breakout_retest_level" if level is not None else None

    if "vwap_pullback" in name:
        level = _finite_float(indicators.get("vwap"))
        return level, "session_vwap" if level is not None else None

    if "support_resistance_rejection" in name:
        direction = str(getattr(signal, "direction", "") or "").lower()
        wanted = "support" if direction == "long" else "resistance" if direction == "short" else None
        for item in levels:
            if wanted and str(item.get("level_type", "")).lower() == wanted:
                level = _finite_float(item.get("price"))
                if level is not None:
                    return level, f"{wanted}_rejection_level"
        # Do not pick a random level when direction/level type is ambiguous.
        return None, None

    # For unknown strategy, only expose a detector-supplied, explicit entry.
    px = _finite_float(getattr(signal, "entry_price", None))
    return (px, "strategy_modelled_entry") if px is not None else (None, None)


def _entry_tolerance(strategy_name: str, signal, entry_reference: float | None) -> float | None:
    """ATR/level tolerances are taken from that strategy's own parameters."""
    ind = getattr(signal, "indicators", None) or {}
    p = getattr(signal, "strategy_params", None) or {}
    name = str(strategy_name or "").lower()

    if "breakout_retest" in name:
        atr = _finite_float(ind.get("atr_at_confirm"))
        mult = _finite_float(p.get("retest_tolerance_atr"))
        return atr * mult if atr is not None and mult is not None else None
    if "vwap_pullback" in name:
        atr = _finite_float(ind.get("atr"))
        mult = _finite_float(p.get("pullback_atr_mult"))
        return atr * mult if atr is not None and mult is not None else None
    if "support_resistance_rejection" in name:
        atr = _finite_float(ind.get("atr"))
        pct = _finite_float(p.get("cluster_tolerance_pct"))
        if entry_reference is None or atr is None:
            return None
        pct_tolerance = entry_reference * pct / 100.0 if pct is not None else 0.0
        return max(pct_tolerance, atr * 0.15)
    return None


def classify_manual_signal(df: pd.DataFrame, signal, strategy_name: str) -> dict[str, Any]:
    """Describe the signal for a human operator using fail-closed freshness rules."""
    status = str(_value(getattr(signal, "status", "NO_SIGNAL")))
    direction = str(getattr(signal, "direction", "") or "").lower() or None
    current = _finite_float(df["close"].iloc[-1]) if len(df) and "close" in df else None
    current_ts = str(df["open_time"].iloc[-1]) if len(df) and "open_time" in df else None
    has_open = bool(getattr(df, "attrs", {}).get("open_candle_included", False))
    ref, ref_kind = strategy_entry_reference(strategy_name, signal)

    result: dict[str, Any] = {
        "classification": NO_SETUP,
        "label_fa": "بدون setup",
        "is_actionable": False,
        "reason": "no_setup",
        "strategy": strategy_name,
        "evaluated_at_utc": datetime.now(timezone.utc).isoformat(),
        "monitoring_note": "Snapshot classification only; market is not continuously monitored after this run.",
        "direction": direction,
        "current_price": current,
        "current_price_timestamp": current_ts,
        "current_candle_is_forming": has_open,
        "entry_reference_price": ref,
        "entry_reference_kind": ref_kind,
        "entry_tolerance": None,
        "entry_zone_low": None,
        "entry_zone_high": None,
        "detector_status": status,
        "remaining_rr_at_current_price": None,
        "risk_levels_status": "not_finalized_for_manual_entry",
    }

    if current is None:
        result.update(classification=PREPARATION, label_fa="آماده‌باش", reason="current_price_unavailable")
        return result

    if status in ("EXPIRED", "MISSED_ENTRY"):
        result.update(classification=STALE, label_fa="منقضی / ورود ازدست‌رفته", reason=status.lower())
        return result

    if status in ("NO_SIGNAL", "INVALID") or getattr(signal, "signal_index", None) is None and status != "WAITING":
        result["reason"] = "no_confirmed_setup"
        return result

    if ref is not None:
        tolerance = _entry_tolerance(strategy_name, signal, ref)
        result["entry_tolerance"] = tolerance
        if tolerance is not None:
            result["entry_zone_low"] = ref - tolerance
            result["entry_zone_high"] = ref + tolerance

    # WAITING means the detector has not confirmed an entry trigger. PENDING
    # means the detector's next-bar execution price is not available yet.
    if status in ("WAITING", "PENDING_ENTRY"):
        result.update(
            classification=PREPARATION,
            label_fa="آماده‌باش — هنوز ورود نیست",
            reason="pattern_incomplete" if status == "WAITING" else "next_bar_open_not_available",
        )
        return result

    if status != "VALID" or direction not in ("long", "short"):
        result.update(classification=STALE, label_fa="غیرقابل‌اقدام", reason="signal_not_valid")
        return result

    n = len(df)
    last_i = n - 1
    signal_i = getattr(signal, "signal_index", None)
    entry_i = getattr(signal, "entry_index", None)
    # The expected entry bar must be the current forming bar, immediately after
    # a completed confirmation. A trigger formed on the live bar is provisional.
    if not has_open:
        result.update(classification=PREPARATION, label_fa="آماده‌باش — کندل زنده در دسترس نیست", reason="live_candle_unavailable")
        return result
    if signal_i != last_i - 1 or entry_i != last_i:
        cls = STALE if entry_i is not None and entry_i < last_i else PREPARATION
        label = "منقضی / ورود ازدست‌رفته" if cls == STALE else "آماده‌باش — منتظر کندل تأییدشده"
        result.update(classification=cls, label_fa=label, reason="signal_not_on_latest_closed_bar")
        return result

    entry = _finite_float(getattr(signal, "entry_price", None))
    stop = _finite_float(getattr(signal, "stop_loss", None))
    target = _finite_float(getattr(signal, "take_profit", None))
    if entry is None or stop is None or target is None:
        result.update(classification=PREPARATION, label_fa="آماده‌باش — ورود/ریسک نهایی نشده", reason="entry_or_risk_levels_missing")
        return result

    # Before plotting/classifying a marketable opportunity, reject any bar whose
    # OHLC already crossed TP or SL: OHLC cannot establish event order reliably.
    live = df.iloc[-1]
    live_high = _finite_float(live.get("high"))
    live_low = _finite_float(live.get("low"))
    if live_high is not None and live_low is not None:
        boundary_touched = (
            live_high >= target or live_low <= stop if direction == "long"
            else live_low <= target or live_high >= stop
        )
        if boundary_touched:
            result.update(classification=STALE, label_fa="منقضی — هدف/حدضرر لمس شده", reason="live_bar_already_touched_tp_or_sl")
            return result

    tolerance = result["entry_tolerance"]
    if tolerance is None:
        result.update(classification=PREPARATION, label_fa="آماده‌باش — محدوده ورود قابل‌محاسبه نیست", reason="strategy_entry_tolerance_unavailable")
        return result
    result["entry_reference_price"] = entry
    result["entry_reference_kind"] = "modelled_next_bar_open"
    result["entry_zone_low"] = entry - tolerance
    result["entry_zone_high"] = entry + tolerance
    if abs(current - entry) > tolerance:
        result.update(classification=STALE, label_fa="منقضی — قیمت از محدوده ورود خارج شده", reason="current_price_outside_strategy_entry_tolerance")
        return result

    if direction == "long":
        risk = current - stop
        reward = target - current
    else:
        risk = stop - current
        reward = current - target
    if risk <= 0 or reward <= 0:
        result.update(classification=STALE, label_fa="منقضی — نسبت ریسک/بازده نامعتبر", reason="current_price_beyond_sl_or_tp")
        return result

    cost_pct = _finite_float(getattr(signal, "estimated_cost_pct", 0.0)) or 0.0
    cost = current * cost_pct / 100.0
    rr_now = (reward - cost) / (risk + cost) if risk + cost > 0 else 0.0
    min_rr = _finite_float((getattr(signal, "strategy_params", None) or {}).get("min_rr")) or 0.0
    result["remaining_rr_at_current_price"] = round(rr_now, 4)
    if rr_now < min_rr:
        result.update(classification=STALE, label_fa="منقضی — بازده باقی‌مانده کافی نیست", reason="remaining_rr_below_strategy_minimum")
        return result

    result.update(
        classification=ACTIONABLE,
        label_fa="قابل‌اقدام — قیمت هنوز در محدوده ورود است",
        is_actionable=True,
        reason="fresh_confirmed_signal_within_strategy_entry_zone",
        risk_levels_status="revalidated_at_current_snapshot",
    )
    return result
