"""Breakout + Retest detector.

Temporal contract:
  - Confirmation at close of retest/confirmation bar → signal_index / signal_timestamp
  - Executable entry modelled at next bar open → entry_index / entry_price (filled by strategy/backtest)
  - ATR margins use ATR available at the event bar (no future ATR)
  - max_signal_age_bars: completed setups older than this are EXPIRED, not current VALID
"""
from __future__ import annotations

from typing import Optional

import numpy as np
import pandas as pd

from signalo.strategies.scalp.common.indicators import atr, swing_highs_lows, cluster_levels, volume_ma
from signalo.strategies.scalp.common.models import SignalType, DetectionStatus, TradeSignal
from signalo.strategies.scalp.common.risk import validate_levels, estimate_roundtrip_cost_pct, ensure_min_risk_stop

DEFAULT_PARAMS = {
    "swing_left": 2,
    "swing_right": 2,
    "cluster_tolerance_pct": 0.18,
    "min_touches": 2,
    "breakout_atr_mult": 0.10,
    "retest_window": 12,
    "retest_tolerance_atr": 0.55,
    "volume_confirm": False,
    "volume_ma_period": 20,
    "volume_mult": 1.1,
    "min_rr": 1.0,
    "sl_buffer_atr": 0.45,
    "tp_rr": 1.6,
    "max_signal_age_bars": 12,  # ~1h on 5m — still show as EXPIRED on chart
    "min_risk_pct": 0.30,  # floor so costs don't auto-kill every 5m setup
}

# Restored from the archived scalp_relaxed package as a preset, so the same
# detector and tests own both behaviours.
RELAXED_PARAMS = {
    **DEFAULT_PARAMS,
    "cluster_tolerance_pct": 0.22,
    "breakout_atr_mult": 0.08,
    "retest_window": 16,
    "retest_tolerance_atr": 0.75,
    "sl_buffer_atr": 0.40,
    "max_signal_age_bars": 18,
    "min_risk_pct": 0.28,
}


def _params(params: dict | None, preset: str = "strict") -> dict:
    base = RELAXED_PARAMS if str(preset).lower() == "relaxed" else DEFAULT_PARAMS
    return {**base, **(params or {})}


def _atr_at(atr_s: pd.Series, idx: int, fallback_price: float) -> float:
    if idx < 0 or idx >= len(atr_s):
        return fallback_price * 0.005
    v = float(atr_s.iloc[idx])
    if np.isnan(v) or v <= 0:
        return fallback_price * 0.005
    return v


def detect_breakout_retest(df: pd.DataFrame, params: dict | None = None,
                           preset: str = "strict") -> TradeSignal:
    p = _params(params, preset)
    signal = TradeSignal(strategy_params=p)
    if len(df) < 50:
        signal.status = DetectionStatus.NO_SIGNAL
        signal.reason = "insufficient_history"
        return signal

    atr_s = atr(df, 14)
    vol_ma = volume_ma(df, p["volume_ma_period"])
    last = len(df) - 1

    sh, sl = swing_highs_lows(df, p["swing_left"], p["swing_right"])
    sh = [s for s in sh if s["index"] + p["swing_right"] <= last]
    sl = [s for s in sl if s["index"] + p["swing_right"] <= last]

    res_levels = cluster_levels(sh, p["cluster_tolerance_pct"], atr_s, p["min_touches"])
    sup_levels = cluster_levels(sl, p["cluster_tolerance_pct"], atr_s, p["min_touches"])
    for lv in res_levels:
        lv["level_type"] = "resistance"
    for lv in sup_levels:
        lv["level_type"] = "support"

    all_levels = res_levels + sup_levels
    signal.related_levels = [
        {"price": lv["price"], "level_type": lv["level_type"], "touches": lv["touches"], "strength": lv["strength"]}
        for lv in all_levels
    ]
    if not all_levels:
        signal.status = DetectionStatus.NO_SIGNAL
        signal.reason = "no_valid_clustered_levels"
        return signal

    # Collect candidates, prefer most recent confirmation
    candidates: list[TradeSignal] = []
    for lv in res_levels:
        cand = _check(df, atr_s, vol_ma, lv, "long", p, last)
        if cand is not None:
            candidates.append(cand)
    for lv in sup_levels:
        cand = _check(df, atr_s, vol_ma, lv, "short", p, last)
        if cand is not None:
            candidates.append(cand)

    if not candidates:
        signal.status = DetectionStatus.NO_SIGNAL
        signal.reason = "no_breakout_retest_pattern"
        return signal

    # Re-apply age on every VALID candidate so ranking sees true status
    max_age = int(p["max_signal_age_bars"])
    for c in candidates:
        if c.status == DetectionStatus.VALID and c.signal_index is not None:
            age = last - c.signal_index
            if age > max_age:
                c.status = DetectionStatus.EXPIRED
                c.signal = SignalType.NO_SIGNAL
                c.reason = f"signal_expired_age_{age}_gt_{max_age}"
                c.warnings = list(c.warnings) + ["completed_setup_too_old_for_current_entry"]
                if c.indicators is not None:
                    c.indicators = {**c.indicators, "signal_age_bars": age}

    def _cand_summary(c: TradeSignal) -> dict:
        return {
            "status": c.status.value if hasattr(c.status, "value") else str(c.status),
            "direction": c.direction,
            "signal_index": c.signal_index,
            "reason": c.reason,
            "level": (c.related_levels or [{}])[0].get("price") if c.related_levels else None,
            "rr": c.risk_reward_ratio,
        }

    # Rank for *active* presentation:
    #   1) Prefer newest confirmation (signal_index) among still-actionable statuses
    #   2) Within same bar, VALID (confirmed) beats WAITING
    #   3) EXPIRED / others only if nothing actionable remains
    # This prevents an old VALID from shadowing a newer WAITING or a newer VALID on another level.
    def rank_key(c: TradeSignal):
        if c.status == DetectionStatus.VALID:
            tier = 0
        elif c.status == DetectionStatus.WAITING:
            tier = 1
        elif c.status == DetectionStatus.EXPIRED:
            tier = 2
        else:
            tier = 3
        # Primary: tier (actionable first); secondary: newest signal_index
        return (tier, -(c.signal_index if c.signal_index is not None else -1))

    candidates.sort(key=rank_key)

    # Prefer first still-actionable candidate; do not stop at an expired head
    best = None
    for c in candidates:
        if c.status in (DetectionStatus.VALID, DetectionStatus.WAITING):
            best = c
            break
    if best is None:
        best = candidates[0]  # may be EXPIRED — historical only

    # Attach full candidate ledger so nothing is silently dropped
    ledger = [_cand_summary(c) for c in candidates]
    best.indicators = {**(best.indicators or {}), "candidates": ledger, "candidates_count": len(ledger)}
    if best.status == DetectionStatus.EXPIRED and any(
        c.status in (DetectionStatus.VALID, DetectionStatus.WAITING) for c in candidates
    ):
        # Should not happen after loop above; defensive
        best.warnings = list(best.warnings) + ["rank_anomaly_expired_over_active"]

    return best


def _check(
    df: pd.DataFrame,
    atr_s: pd.Series,
    vol_ma: pd.Series,
    level: dict,
    direction: str,
    p: dict,
    last: int,
) -> Optional[TradeSignal]:
    price = level["price"]
    n = len(df)
    start_search = level["last_index"] + 1
    breakout_idx = None

    for i in range(start_search, n):
        # ATR at breakout bar — no future leakage
        atr_bo = _atr_at(atr_s, i, price)
        margin = max(atr_bo * p["breakout_atr_mult"], price * 0.0005)
        c = float(df["close"].iloc[i])
        if direction == "long" and c > price + margin:
            breakout_idx = i
            break
        if direction == "short" and c < price - margin:
            breakout_idx = i
            break

    if breakout_idx is None:
        return None

    atr_bo = _atr_at(atr_s, breakout_idx, price)
    margin = max(atr_bo * p["breakout_atr_mult"], price * 0.0005)
    confirming: list[str] = []
    rejecting: list[str] = []

    if p["volume_confirm"]:
        v = float(df["volume"].iloc[breakout_idx])
        vm = float(vol_ma.iloc[breakout_idx]) if breakout_idx < len(vol_ma) else 0.0
        if vm > 0 and v >= vm * p["volume_mult"]:
            confirming.append("volume_spike_on_breakout")
        else:
            rejecting.append("no_volume_confirmation")

    retest_end = min(breakout_idx + p["retest_window"], n - 1)
    retest_idx = None

    for i in range(breakout_idx + 1, retest_end + 1):
        atr_rt = _atr_at(atr_s, i, price)
        retest_tol = atr_rt * p["retest_tolerance_atr"]
        h = float(df["high"].iloc[i])
        l = float(df["low"].iloc[i])
        c = float(df["close"].iloc[i])
        if direction == "long":
            if c < price - margin:
                rejecting.append("breakout_invalidated")
                return None
            if l <= price + retest_tol and l >= price - retest_tol and c > price:
                retest_idx = i
                break
        else:
            if c > price + margin:
                rejecting.append("breakout_invalidated")
                return None
            if h >= price - retest_tol and h <= price + retest_tol and c < price:
                retest_idx = i
                break

    if retest_idx is None:
        if last < breakout_idx + p["retest_window"]:
            return TradeSignal(
                signal=SignalType.WAIT,
                status=DetectionStatus.WAITING,
                direction=direction,
                reason="awaiting_retest",
                confirming_factors=confirming,
                rejecting_factors=rejecting,
                signal_index=breakout_idx,
                signal_timestamp=str(df["open_time"].iloc[breakout_idx]) if "open_time" in df.columns else None,
                related_levels=[{"price": price, "level_type": level["level_type"]}],
                strategy_params=p,
            )
        rejecting.append("retest_window_expired")
        return None

    conf_i = retest_idx
    c_conf = float(df["close"].iloc[conf_i])
    atr_conf = _atr_at(atr_s, conf_i, price)

    if direction == "long":
        if c_conf <= price:
            rejecting.append("retest_close_not_above")
            return None
        confirming.append("retest_held_support")
    else:
        if c_conf >= price:
            rejecting.append("retest_close_not_below")
            return None
        confirming.append("retest_held_resistance")

    # Signal price = confirmation close; executable entry = next open when available
    signal_price = c_conf
    ts = str(df["open_time"].iloc[conf_i]) if "open_time" in df.columns else None
    entry_index = conf_i + 1 if conf_i + 1 < n else None
    entry_ts = None
    entry_price = None
    if entry_index is not None:
        entry_ts = str(df["open_time"].iloc[entry_index]) if "open_time" in df.columns else None
        entry_price = float(df["open"].iloc[entry_index])

    # SL anchored to broken level ± ATR buffer at confirmation
    # TP from risk measured at *executable* entry when known, else signal_price
    sl_buf = atr_conf * p["sl_buffer_atr"]
    ref = entry_price if entry_price is not None else signal_price
    if direction == "long":
        stop = price - sl_buf
        stop = ensure_min_risk_stop(ref, stop, "long", float(p.get("min_risk_pct", 0.30)))
        risk = ref - stop
        if risk <= 0:
            rejecting.append("non_positive_risk_at_entry")
            return TradeSignal(
                signal=SignalType.NO_SIGNAL, status=DetectionStatus.NO_SIGNAL,
                reason="non_positive_risk_at_entry", rejecting_factors=rejecting, strategy_params=p,
            )
        target = ref + risk * p["tp_rr"]
    else:
        stop = price + sl_buf
        stop = ensure_min_risk_stop(ref, stop, "short", float(p.get("min_risk_pct", 0.30)))
        risk = stop - ref
        if risk <= 0:
            rejecting.append("non_positive_risk_at_entry")
            return TradeSignal(
                signal=SignalType.NO_SIGNAL, status=DetectionStatus.NO_SIGNAL,
                reason="non_positive_risk_at_entry", rejecting_factors=rejecting, strategy_params=p,
            )
        target = ref - risk * p["tp_rr"]

    ok, reason, rr = validate_levels(ref, stop, target, direction, min_rr=p["min_rr"])
    if not ok:
        rejecting.append(reason)
        return TradeSignal(
            signal=SignalType.NO_SIGNAL,
            status=DetectionStatus.NO_SIGNAL,
            reason=reason,
            rejecting_factors=rejecting,
            strategy_params=p,
        )

    age = last - conf_i
    status = DetectionStatus.VALID
    sig_type = SignalType.LONG if direction == "long" else SignalType.SHORT
    reason_str = "breakout_retest_confirmed"
    if age > p["max_signal_age_bars"]:
        status = DetectionStatus.EXPIRED
        sig_type = SignalType.NO_SIGNAL
        reason_str = f"signal_expired_age_{age}_gt_{p['max_signal_age_bars']}"

    return TradeSignal(
        signal=sig_type,
        status=status,
        direction=direction,
        signal_price=round(signal_price, 8),
        entry_price=round(entry_price, 8) if entry_price is not None else None,
        stop_loss=round(stop, 8),
        take_profit=round(target, 8),
        risk_reward_ratio=round(rr, 3) if rr else None,
        confidence_score=min(0.95, 0.5 + level["strength"] * 0.3),
        reason=reason_str,
        confirming_factors=confirming,
        rejecting_factors=rejecting,
        signal_index=conf_i,
        signal_timestamp=ts,
        entry_index=entry_index,
        entry_timestamp=entry_ts,
        related_levels=[{"price": price, "level_type": level["level_type"], "touches": level["touches"]}],
        indicators={
            "atr_at_breakout": atr_bo,
            "atr_at_confirm": atr_conf,
            "level_price": price,
            "breakout_index": breakout_idx,
            "retest_index": retest_idx,
            "signal_age_bars": age,
        },
        strategy_params=p,
        estimated_cost_pct=estimate_roundtrip_cost_pct(),
    )
