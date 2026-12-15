"""Support/Resistance Rejection + Mean Reversion detector.

Long and Short paths are independent:
  - Long  scans support levels only (sup_levels)
  - Short scans resistance levels only (res_levels)
If both produce a valid candidate on the same bar, the closer level (by price
distance to close) wins; ties break toward Long (documented, deterministic).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from signalo.strategies.scalp.common.indicators import atr, swing_highs_lows, cluster_levels
from signalo.strategies.scalp.common.models import SignalType, DetectionStatus, TradeSignal
from signalo.strategies.scalp.common.risk import validate_levels, estimate_roundtrip_cost_pct, ensure_min_risk_stop

DEFAULT_PARAMS = {
    "swing_left": 2,
    "swing_right": 2,
    "cluster_tolerance_pct": 0.18,
    "min_touches": 2,
    "max_level_age_bars": 150,
    "wick_body_ratio_min": 0.6,
    "penetration_atr_max": 0.55,
    "min_rr": 1.0,
    "sl_buffer_atr": 0.35,
    "tp_mode": "mid_or_opposite",
    "fixed_rr_multiple": 1.5,
    "max_signal_age_bars": 12,
    "min_risk_pct": 0.30,
    "rejection_lookback_bars": 8,
}

RELAXED_PARAMS = {
    **DEFAULT_PARAMS,
    "cluster_tolerance_pct": 0.22,
    "max_level_age_bars": 180,
    "wick_body_ratio_min": 0.35,
    "penetration_atr_max": 0.75,
    "sl_buffer_atr": 0.30,
    "max_signal_age_bars": 18,
    "min_risk_pct": 0.28,
    "rejection_lookback_bars": 14,
}


def _params(params: dict | None, preset: str = "strict") -> dict:
    base = RELAXED_PARAMS if str(preset).lower() == "relaxed" else DEFAULT_PARAMS
    return {**base, **(params or {})}


def _compute_target(entry: float, stop: float, direction: str, opposite_price, p: dict) -> float:
    mode = p.get("tp_mode", "mid_or_opposite")
    if mode == "fixed_rr":
        risk = abs(entry - stop)
        mult = float(p.get("fixed_rr_multiple", 1.8))
        if direction == "long":
            return entry + risk * mult
        return entry - risk * mult
    # mid_or_opposite (default)
    if direction == "long":
        if opposite_price is not None and opposite_price > entry:
            return entry + (opposite_price - entry) * 0.7
        risk = entry - stop
        return entry + risk * float(p.get("fixed_rr_multiple", 1.8))
    if opposite_price is not None and opposite_price < entry:
        return entry - (entry - opposite_price) * 0.7
    risk = stop - entry
    return entry - risk * float(p.get("fixed_rr_multiple", 1.8))


def _try_long_support(
    df: pd.DataFrame,
    last: int,
    lv: dict,
    atr_last: float,
    o: float, h: float, l: float, c: float,
    body: float, lower_wick: float,
    res_levels: list,
    p: dict,
) -> TradeSignal | None:
    price = lv["price"]
    tol = max(lv.get("tolerance", price * 0.001), atr_last * 0.15)
    penetrated = (price - l) / atr_last if atr_last > 0 else 0.0
    # Must touch/near support from above
    if h < price - tol and l > price + tol:
        return None
    if l > price + tol:
        return None  # never reached support
    if penetrated > p["penetration_atr_max"] and c < price:
        return None  # deep break without reclaim
    close_tol = 0.85 if p.get("_relaxed") else 0.5
    wick_floor = 0.12 if p.get("_relaxed") else 0.2
    if c < price - tol * close_tol:
        return None  # closed below support
    if lower_wick / body < p["wick_body_ratio_min"] and lower_wick < atr_last * wick_floor:
        return None
    roc5 = (c / float(df["close"].iloc[max(0, last - 5)]) - 1) * 100
    if roc5 < -3.0:
        return None  # only block extreme dump

    entry = c
    stop = min(l, price) - atr_last * p["sl_buffer_atr"]
    stop = ensure_min_risk_stop(entry, stop, "long", float(p.get("min_risk_pct", 0.30)))
    opposite = None
    if res_levels:
        above = [r for r in res_levels if r["price"] > entry]
        if above:
            opposite = min(above, key=lambda x: x["price"])["price"]
    target = _compute_target(entry, stop, "long", opposite, p)
    ok, reason, rr = validate_levels(entry, stop, target, "long", min_rr=p["min_rr"])
    if not ok:
        return None

    ts = str(df["open_time"].iloc[last]) if "open_time" in df.columns else None
    entry_idx = last + 1 if last + 1 < len(df) else None
    return TradeSignal(
        signal=SignalType.LONG,
        status=DetectionStatus.VALID,
        direction="long",
        signal_price=round(entry, 8),
        # The rejection close is not an executable entry without a next bar.
        entry_price=round(float(df["open"].iloc[entry_idx]), 8) if entry_idx is not None else None,
        entry_index=entry_idx,
        entry_timestamp=(
            str(df["open_time"].iloc[entry_idx])
            if entry_idx is not None and "open_time" in df.columns
            else None
        ),
        stop_loss=round(stop, 8),
        take_profit=round(target, 8),
        risk_reward_ratio=round(rr, 3) if rr else None,
        confidence_score=min(0.9, 0.5 + lv["strength"] * 0.3),
        reason="support_rejection_confirmed",
        confirming_factors=["support_rejection", "lower_wick", f"touches={lv['touches']}"],
        signal_index=last,
        signal_timestamp=ts,
        related_levels=[{"price": price, "level_type": "support", "touches": lv["touches"]}],
        indicators={"atr": atr_last, "lower_wick": lower_wick, "body": body, "tp_mode": p.get("tp_mode")},
        strategy_params=p,
        estimated_cost_pct=estimate_roundtrip_cost_pct(),
    )


def _try_short_resistance(
    df: pd.DataFrame,
    last: int,
    lv: dict,
    atr_last: float,
    o: float, h: float, l: float, c: float,
    body: float, upper_wick: float,
    sup_levels: list,
    p: dict,
) -> TradeSignal | None:
    price = lv["price"]
    tol = max(lv.get("tolerance", price * 0.001), atr_last * 0.15)
    penetrated = (h - price) / atr_last if atr_last > 0 else 0.0
    if l > price + tol and h < price - tol:
        return None
    if h < price - tol:
        return None  # never reached resistance
    if penetrated > p["penetration_atr_max"] and c > price:
        return None
    close_tol = 0.85 if p.get("_relaxed") else 0.5
    wick_floor = 0.12 if p.get("_relaxed") else 0.2
    if c > price + tol * close_tol:
        return None  # closed above resistance
    if upper_wick / body < p["wick_body_ratio_min"] and upper_wick < atr_last * wick_floor:
        return None
    roc5 = (c / float(df["close"].iloc[max(0, last - 5)]) - 1) * 100
    if roc5 > 3.0:
        return None  # strong up momentum blocks short

    entry = c
    stop = max(h, price) + atr_last * p["sl_buffer_atr"]
    stop = ensure_min_risk_stop(entry, stop, "short", float(p.get("min_risk_pct", 0.30)))
    opposite = None
    if sup_levels:
        below = [s for s in sup_levels if s["price"] < entry]
        if below:
            opposite = max(below, key=lambda x: x["price"])["price"]
    target = _compute_target(entry, stop, "short", opposite, p)
    ok, reason, rr = validate_levels(entry, stop, target, "short", min_rr=p["min_rr"])
    if not ok:
        return None

    ts = str(df["open_time"].iloc[last]) if "open_time" in df.columns else None
    entry_idx = last + 1 if last + 1 < len(df) else None
    return TradeSignal(
        signal=SignalType.SHORT,
        status=DetectionStatus.VALID,
        direction="short",
        signal_price=round(entry, 8),
        # The rejection close is not an executable entry without a next bar.
        entry_price=round(float(df["open"].iloc[entry_idx]), 8) if entry_idx is not None else None,
        entry_index=entry_idx,
        entry_timestamp=(
            str(df["open_time"].iloc[entry_idx])
            if entry_idx is not None and "open_time" in df.columns
            else None
        ),
        stop_loss=round(stop, 8),
        take_profit=round(target, 8),
        risk_reward_ratio=round(rr, 3) if rr else None,
        confidence_score=min(0.9, 0.5 + lv["strength"] * 0.3),
        reason="resistance_rejection_confirmed",
        confirming_factors=["resistance_rejection", "upper_wick", f"touches={lv['touches']}"],
        signal_index=last,
        signal_timestamp=ts,
        related_levels=[{"price": price, "level_type": "resistance", "touches": lv["touches"]}],
        indicators={"atr": atr_last, "upper_wick": upper_wick, "body": body, "tp_mode": p.get("tp_mode")},
        strategy_params=p,
        estimated_cost_pct=estimate_roundtrip_cost_pct(),
    )


def detect_sr_rejection(df: pd.DataFrame, params: dict | None = None,
                        preset: str = "strict") -> TradeSignal:
    p = _params(params, preset)
    relaxed = str(preset).lower() == "relaxed"
    p["_relaxed"] = relaxed
    signal = TradeSignal(strategy_params=p)
    if len(df) < 50:
        signal.status = DetectionStatus.NO_SIGNAL
        signal.reason = "insufficient_history"
        return signal

    atr_s = atr(df, 14)
    last = len(df) - 1
    atr_last = (
        float(atr_s.iloc[last])
        if not np.isnan(atr_s.iloc[last])
        else float(df["close"].iloc[last]) * 0.005
    )
    sh, sl = swing_highs_lows(df, p["swing_left"], p["swing_right"])
    sh = [s for s in sh if s["index"] + p["swing_right"] <= last]
    sl = [s for s in sl if s["index"] + p["swing_right"] <= last]
    res_levels = cluster_levels(sh, p["cluster_tolerance_pct"], atr_s, p["min_touches"])
    sup_levels = cluster_levels(sl, p["cluster_tolerance_pct"], atr_s, p["min_touches"])
    for lv in res_levels:
        lv["level_type"] = "resistance"
    for lv in sup_levels:
        lv["level_type"] = "support"

    close = float(df["close"].iloc[last])

    def relevant(lv):
        age = last - lv["last_index"]
        if age > p["max_level_age_bars"]:
            return False
        return abs(lv["price"] - close) <= atr_last * 8

    res_levels = [lv for lv in res_levels if relevant(lv)]
    sup_levels = [lv for lv in sup_levels if relevant(lv)]
    signal.related_levels = [
        {
            "price": lv["price"],
            "level_type": lv["level_type"],
            "touches": lv["touches"],
            "strength": lv["strength"],
        }
        for lv in res_levels + sup_levels
    ]
    if not res_levels and not sup_levels:
        signal.status = DetectionStatus.NO_SIGNAL
        signal.reason = "no_relevant_sr_levels"
        return signal

    # Scan recent bars; keep all hits, prefer newest bar then nearest level
    lookback = int(p.get("rejection_lookback_bars", 8))
    all_cands: list[TradeSignal] = []
    start_i = max(last - lookback + 1, 20)
    for bar_i in range(last, start_i - 1, -1):
        o = float(df["open"].iloc[bar_i])
        h = float(df["high"].iloc[bar_i])
        l = float(df["low"].iloc[bar_i])
        c = float(df["close"].iloc[bar_i])
        atr_i = float(atr_s.iloc[bar_i]) if not np.isnan(atr_s.iloc[bar_i]) else atr_last
        body = abs(c - o) or 1e-12
        upper_wick = h - max(o, c)
        lower_wick = min(o, c) - l
        # only levels near this bar (avoid distant S/R false hits)
        close_mult, wick_mult = (2.8, 1.6) if relaxed else (2.0, 1.25)
        near_sup = [lv for lv in sup_levels if abs(lv["price"] - c) <= atr_i * close_mult and abs(lv["price"] - l) <= atr_i * wick_mult]
        near_res = [lv for lv in res_levels if abs(lv["price"] - c) <= atr_i * close_mult and abs(lv["price"] - h) <= atr_i * wick_mult]
        for lv in sorted(near_sup, key=lambda x: abs(x["price"] - c)):
            cand = _try_long_support(
                df, bar_i, lv, atr_i, o, h, l, c, body, lower_wick, res_levels, p
            )
            if cand is not None:
                cand.signal_index = bar_i
                all_cands.append(cand)
                break
        for lv in sorted(near_res, key=lambda x: abs(x["price"] - c)):
            cand = _try_short_resistance(
                df, bar_i, lv, atr_i, o, h, l, c, body, upper_wick, sup_levels, p
            )
            if cand is not None:
                cand.signal_index = bar_i
                all_cands.append(cand)
                break

    best: TradeSignal | None = None
    if all_cands:
        # newest confirmation first; on tie closer level to that bar close
        def rank(c: TradeSignal):
            idx = c.signal_index if c.signal_index is not None else -1
            lv_price = (c.related_levels or [{}])[0].get("price") or 0.0
            c_ref = float(df["close"].iloc[idx]) if idx >= 0 else close
            return (-idx, abs(lv_price - c_ref))
        all_cands.sort(key=rank)
        best = all_cands[0]
        best.indicators = {
            **(best.indicators or {}),
            "candidates": [
                {"dir": c.direction, "idx": c.signal_index, "reason": c.reason}
                for c in all_cands
            ],
        }

    if best is None:
        signal.status = DetectionStatus.NO_SIGNAL
        signal.reason = "no_valid_rejection_at_sr"
        signal.indicators = {
            **(signal.indicators or {}),
            "sr_levels_checked": len(res_levels) + len(sup_levels),
            "rejection_lookback": lookback,
        }
        return signal

    # Age relative to last closed bar
    age = last - (best.signal_index if best.signal_index is not None else last)
    if age > p["max_signal_age_bars"]:
        best.status = DetectionStatus.EXPIRED
        best.reason = f"signal_expired_age_{age}_gt_{p['max_signal_age_bars']}"
    return best
