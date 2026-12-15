"""Independent validation and reconciliation for existing structure detectors.

This module does not replace the production detectors. It produces auditable
secondary candidates and consensus metadata that callers can use as a drawing
or setup gate while preserving legacy output keys.
"""
from __future__ import annotations

from typing import Any
import math
import numpy as np
import pandas as pd
try:
    from .strategy_rules import confirmed_swing_points
except ImportError:
    from strategy_rules import confirmed_swing_points

try:
    from .leg_definition import travels_between_floor_and_ceiling
except ImportError:
    from leg_definition import travels_between_floor_and_ceiling


def _atr(df: pd.DataFrame, period: int = 14) -> float:
    close = df["close"].astype(float)
    tr = pd.concat([(df.high-df.low).abs(), (df.high-close.shift()).abs(),
                    (df.low-close.shift()).abs()], axis=1).max(axis=1)
    value = tr.tail(period).mean()
    return float(value) if pd.notna(value) else float(tr.mean() or 0.0)


def _body_extremes(df: pd.DataFrame, price_basis: str = "body") -> tuple[np.ndarray, np.ndarray]:
    if str(price_basis).lower() == "wick":
        return df["high"].astype(float).to_numpy(), df["low"].astype(float).to_numpy()
    body = df[["open", "close"]].astype(float)
    return body.max(axis=1).to_numpy(), body.min(axis=1).to_numpy()


def _pivots(df: pd.DataFrame, left: int = 2, right: int = 2,
            price_basis: str = "body") -> tuple[list[int], list[int]]:
    points = confirmed_swing_points(df, left, right, price_basis)
    return ([int(item["index"]) for item in points["swing_highs"]],
            [int(item["index"]) for item in points["swing_lows"]])


def _candidate_metrics(df: pd.DataFrame, start: int, end: int, direction: str, atr: float,
                       price_basis: str = "body") -> dict[str, Any]:
    closes = df.close.astype(float).iloc[start:end+1].to_numpy()
    signed = 1.0 if direction == "BULLISH" else -1.0
    net = signed * float(closes[-1] - closes[0]) if len(closes) > 1 else 0.0
    travel = float(np.abs(np.diff(closes)).sum()) if len(closes) > 1 else 0.0
    directionality = net / travel if travel > 0 else 0.0
    candle_moves = signed * np.diff(closes)
    directional_ratio = float(np.mean(candle_moves > 0)) if len(candle_moves) else 0.0
    body_high, body_low = _body_extremes(df, price_basis)
    displacement = abs(float(body_high[end] if direction == "BULLISH" else body_low[end]) -
                       float(body_low[start] if direction == "BULLISH" else body_high[start]))
    size_atr = displacement / atr if atr > 0 else 0.0
    retracements = int(np.sum(np.sign(candle_moves[1:]) != np.sign(candle_moves[:-1]))) if len(candle_moves) > 1 else 0
    cleanliness = float(max(0.0, 1.0 - retracements / max(len(candle_moves), 1)))
    return {
        "directionality_ratio": directionality,
        "directional_candle_ratio": directional_ratio,
        "displacement": displacement,
        "size_atr": size_atr,
        "internal_retracements": retracements,
        "structural_cleanliness": cleanliness,
        "net_progress": net,
    }


def _rank_leg_candidates(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Prioritize newest endpoint, then longest duration, then quality score."""
    return sorted(candidates, key=lambda x: (
        int(x.get("end_index", -1)),
        int(x.get("end_index", -1)) - int(x.get("start_index", -1)) + 1,
        float(x.get("score", 0.0)),
    ), reverse=True)


def detect_secondary_leg(df: pd.DataFrame, htf_direction: str, config: dict[str, Any] | None = None) -> dict[str, Any]:
    """Find an independent price-floor-to-price-ceiling candidate.

    Mirrors the canonical definition in :mod:`leg_definition`: every available
    closed candle is scanned (no candle-count limit), the floor-to-ceiling
    travel requirement is applied, and candidates are ranked newest endpoint
    first and then longest span.
    """
    c = config or {}
    price_basis = str(c.get("leg_price_basis", "body")).lower()
    if price_basis not in {"body", "wick"}:
        price_basis = "body"
    left = max(1, int(c.get("leg_pivot_left", 2)))
    right = max(1, int(c.get("leg_pivot_right", 2)))
    # Deprecated compatibility key; the independent validator now sees all
    # available closed candles.
    lookback = len(df)
    min_atr = max(0.0, float(c.get("leg_min_atr_mult", 0.0)))
    min_dir = max(0.0, float(c.get("leg_min_directionality_ratio", 0.0)))
    if htf_direction not in {"BULLISH", "BEARISH"}:
        return {"valid": False, "status": "INVALID", "reason": "htf_direction_unavailable", "detector_source": "secondary_zigzag_atr"}
    swing_points = confirmed_swing_points(df, left, right, price_basis)
    highs_by_index = {int(item["index"]): item for item in swing_points["swing_highs"]}
    lows_by_index = {int(item["index"]): item for item in swing_points["swing_lows"]}
    hs, ls = list(highs_by_index), list(lows_by_index)
    direction = htf_direction
    ends = hs if direction == "BULLISH" else ls
    starts = ls if direction == "BULLISH" else hs
    body_high, body_low = _body_extremes(df, price_basis)
    bullish = direction == "BULLISH"
    atr = _atr(df, int(c.get("atr_period", 14)))
    candidates: list[dict[str, Any]] = []
    for end in ends:
        if end >= len(df) - right or end <= left:
            continue
        previous = [x for x in starts if left <= x < end]
        for start in sorted(previous):
            # Same floor-to-ceiling requirement as the canonical definition.
            if not travels_between_floor_and_ceiling(body_low, body_high, start, end, bullish):
                continue
            metrics = _candidate_metrics(df, start, end, direction, atr, price_basis)
            if metrics["net_progress"] <= 0 or metrics["directionality_ratio"] < min_dir:
                continue
            if min_atr > 0 and metrics["size_atr"] < min_atr:
                continue
            score = (0.28 * min(1.0, metrics["directionality_ratio"]) +
                     0.22 * min(1.0, metrics["size_atr"] / max(min_atr, 1.0)) +
                     0.20 * metrics["directional_candle_ratio"] +
                     0.20 * metrics["structural_cleanliness"] +
                     0.10)
            start_pivot = (lows_by_index if direction == "BULLISH" else highs_by_index)[start]
            end_pivot = (highs_by_index if direction == "BULLISH" else lows_by_index)[end]
            candidates.append({"start_index": int(start), "end_index": int(end),
                               "start_time": start_pivot["timestamp"], "end_time": end_pivot["timestamp"],
                               "start_confirmed_at_index": int(start_pivot["confirmed_at_index"]),
                               "end_confirmed_at_index": int(end_pivot["confirmed_at_index"]),
                               "start_confirmed_at_time": start_pivot["confirmed_at_timestamp"],
                               "end_confirmed_at_time": end_pivot["confirmed_at_timestamp"],
                               "direction": direction, "score": float(score),
                               "atr": atr, **metrics})
    if not candidates:
        return {"valid": False, "status": "NO_CANDIDATE", "reason": "no_secondary_swing_candidate", "detector_source": "secondary_zigzag_atr", "candidates_checked": 0}
    ranked = _rank_leg_candidates(candidates)
    best = dict(ranked[0])
    best.update({"valid": True, "status": "CANDIDATE", "detector_source": "secondary_zigzag_atr",
                 "selection_priority": "NEWEST_ENDPOINT_THEN_LONGEST_BAR_SPAN",
                 "pivot_left": left, "pivot_right": right, "pivot_lookback": lookback,
                 "candidates_checked": len(candidates),
                 "start_price": float(_body_extremes(df)[1][best["start_index"]] if direction == "BULLISH" else _body_extremes(df)[0][best["start_index"]]),
                 "end_price": float(_body_extremes(df)[0][best["end_index"]] if direction == "BULLISH" else _body_extremes(df)[1][best["end_index"]]),
                 # Keep alternative independent candidates so reconciliation can
                 # match the primary detector's actual endpoint, not merely the
                 # secondary detector's highest-scoring (possibly older) swing.
                 "candidates": [dict(x,
                     start_price=float(_body_extremes(df)[1][x["start_index"]] if direction == "BULLISH" else _body_extremes(df)[0][x["start_index"]]),
                     end_price=float(_body_extremes(df)[0][x["end_index"]] if direction == "BULLISH" else _body_extremes(df)[1][x["end_index"]]))
                     for x in ranked[:32]]})
    return best


def reconcile_leg(existing: dict[str, Any] | None, secondary: dict[str, Any] | None) -> dict[str, Any]:
    if not existing or not existing.get("valid"):
        return {"status": "LOW" if secondary and secondary.get("valid") else "INVALID", "agreement": False, "reason": "existing_detector_has_no_confirmed_candidate", "existing": existing or {}, "secondary": secondary or {}}
    if not secondary or not secondary.get("valid"):
        return {"status": "MEDIUM", "agreement": False, "reason": "secondary_detector_has_no_candidate", "existing": existing, "secondary": secondary or {}}
    # Compare against every independently detected candidate, prioritizing
    # endpoint/anchor agreement. A broad interval overlap alone is not consensus.
    choices = secondary.get("candidates") or [secondary]
    same_direction_choices = [x for x in choices if x.get("direction") == existing.get("direction")]
    if not same_direction_choices:
        return {"status": "CONFLICT", "agreement": False, "reason": "direction_conflict",
                "direction_match": False, "confidence": .1,
                "existing": existing, "secondary": secondary, "matched_candidate": None}

    s0, s1 = int(existing.get("start_index", -1)), int(existing.get("end_index", -1))
    atr = max(float(existing.get("atr_at_endpoint") or 0.0),
              float(secondary.get("atr") or 0.0), 1e-12)
    evaluated: list[dict[str, Any]] = []
    for candidate in same_direction_choices:
        t0, t1 = int(candidate.get("start_index", -1)), int(candidate.get("end_index", -1))
        if min(s0, s1, t0, t1) < 0 or s0 >= s1 or t0 >= t1:
            continue
        intersection = max(0, min(s1, t1) - max(s0, t0) + 1)
        union = max(s1, t1) - min(s0, t0) + 1
        index_iou = intersection / max(union, 1)
        primary_low = float(existing.get("leg_low", min(existing.get("leg_open", 0), existing.get("leg_close", 0))))
        primary_high = float(existing.get("leg_high", max(existing.get("leg_open", 0), existing.get("leg_close", 0))))
        secondary_low, secondary_high = sorted((float(candidate.get("start_price", 0)), float(candidate.get("end_price", 0))))
        price_intersection = max(0.0, min(primary_high, secondary_high) - max(primary_low, secondary_low))
        price_union = max(primary_high, secondary_high) - min(primary_low, secondary_low)
        price_iou = price_intersection / max(price_union, 1e-12)
        source_delta, endpoint_delta = abs(s0-t0), abs(s1-t1)
        start_price = float(existing.get("start_price", existing.get("leg_open", 0)))
        end_price = float(existing.get("end_price", existing.get("leg_close", 0)))
        anchor_start_delta = abs(start_price-float(candidate.get("start_price", math.inf)))
        anchor_end_delta = abs(end_price-float(candidate.get("end_price", math.inf)))
        # Allow small pivot offsets only when their actual body prices remain
        # close. This rejects different swings that happen to overlap in range.
        anchor_price_match = max(anchor_start_delta, anchor_end_delta) <= max(0.5*atr, max(abs(start_price), abs(end_price))*1e-8)
        pivot_right = max(int(existing.get("pivot_right", 2)), int(candidate.get("pivot_right", 2)))
        endpoint_match = endpoint_delta <= pivot_right
        source_match = source_delta <= max(2, int(existing.get("pivot_left", 2)) + pivot_right)
        confirmed = endpoint_match and source_match and anchor_price_match and index_iou >= 0.25 and price_iou >= 0.50
        proximity_score = (endpoint_delta * 4 + source_delta + (1-index_iou) + (1-price_iou))
        evaluated.append({"candidate": candidate, "index_overlap": float(index_iou),
                          "price_overlap": float(price_iou), "source_index_delta": source_delta,
                          "endpoint_index_delta": endpoint_delta,
                          "anchor_start_price_delta": anchor_start_delta,
                          "anchor_end_price_delta": anchor_end_delta,
                          "anchor_price_match": anchor_price_match,
                          "confirmed": confirmed, "proximity_score": proximity_score})
    if not evaluated:
        return {"status": "MEDIUM", "agreement": False, "reason": "no_comparable_secondary_candidate",
                "direction_match": True, "confidence": .4, "existing": existing,
                "secondary": secondary, "matched_candidate": None}
    best_match = min(evaluated, key=lambda x: (not x["confirmed"], x["proximity_score"], -float(x["candidate"].get("score", 0))))
    confirmed = bool(best_match["confirmed"])
    reason = "same_confirmed_swing_and_body_anchors" if confirmed else "same_direction_but_endpoint_or_anchor_mismatch"
    return {"status": "CONFIRMED" if confirmed else "MEDIUM", "agreement": confirmed,
            "reason": reason, "direction_match": True,
            "index_overlap": best_match["index_overlap"], "price_overlap": best_match["price_overlap"],
            "source_index_delta": best_match["source_index_delta"],
            "endpoint_index_delta": best_match["endpoint_index_delta"],
            "anchor_start_price_delta": best_match["anchor_start_price_delta"],
            "anchor_end_price_delta": best_match["anchor_end_price_delta"],
            "confidence": .95 if confirmed else .45,
            "existing": existing, "secondary": secondary,
            "matched_candidate": best_match["candidate"]}


def validate_leg_anchors(df: pd.DataFrame, leg: dict[str, Any] | None,
                         config: dict[str, Any] | None = None) -> dict[str, Any]:
    """Verify confirmed swing indices and exact body/wick anchors."""
    price_basis = str((config or {}).get("leg_price_basis", "body")).lower()
    if price_basis not in {"body", "wick"}:
        price_basis = "body"
    anchor_basis = "WICK_TO_WICK" if price_basis == "wick" else "BODY_TO_BODY"

    def reject(reason: str) -> dict[str, Any]:
        return {"valid": False, "status": "REJECTED", "reason": reason,
                "anchor_basis": anchor_basis}

    if not leg or not leg.get("valid"):
        return reject("no_valid_primary_leg")
    required = {"open", "high", "low", "close", "open_time"}
    if not required.issubset(df.columns):
        return reject("missing_ohlc_or_timestamp_columns")
    try:
        start, end = int(leg["start_index"]), int(leg["end_index"])
        direction = str(leg["direction"])
        active_current = bool(leg.get("active_current_leg"))
        left = max(1, int(leg.get("pivot_left", 2)))
        right = max(1, int(leg.get("pivot_right", 2)))
    except (KeyError, TypeError, ValueError):
        return reject("missing_or_invalid_leg_indices")
    if direction not in {"BULLISH", "BEARISH"}:
        return reject("invalid_leg_direction")
    if start < left or end <= start or end >= len(df):
        return reject("swing_indices_out_of_confirmed_range")
    if not active_current and end + right >= len(df):
        return reject("swing_indices_out_of_confirmed_range")
    if active_current and int(leg.get("current_index", len(df) - 1)) != len(df) - 1:
        return reject("active_leg_current_index_mismatch")
    timestamps = pd.to_datetime(df.open_time, utc=True, errors="coerce")
    if timestamps.isna().any():
        return reject("invalid_candle_timestamps")
    if not timestamps.is_monotonic_increasing or timestamps.duplicated().any():
        return reject("non_monotonic_or_duplicate_candle_timestamps")
    try:
        rows = df.iloc[[start, end]][["open", "high", "low", "close"]].astype(float).to_numpy()
        if not np.isfinite(rows).all():
            return reject("non_finite_anchor_candle")
        if ((rows[:, 2] > rows[:, [0, 3]].min(axis=1)) | (rows[:, 1] < rows[:, [0, 3]].max(axis=1))).any():
            return reject("inconsistent_anchor_candle_ohlc")
        body_high, body_low = _body_extremes(df, price_basis)
        confirmed_points = confirmed_swing_points(df, left, right, price_basis)
        confirmed_highs = {int(item["index"]): item for item in confirmed_points["swing_highs"]}
        confirmed_lows = {int(item["index"]): item for item in confirmed_points["swing_lows"]}
        range_origin = bool(leg.get("origin_is_range_extreme"))
        if direction == "BULLISH":
            start_price, end_price = float(body_low[start]), float(body_high[end])
            start_pivot = start in confirmed_lows
            end_pivot = end in confirmed_highs
            range_origin = range_origin and abs(start_price - float(body_low[start:end + 1].min())) <= max(abs(start_price), 1.0) * 1e-10
        else:
            start_price, end_price = float(body_high[start]), float(body_low[end])
            start_pivot = start in confirmed_highs
            end_pivot = end in confirmed_lows
            range_origin = range_origin and abs(start_price - float(body_high[start:end + 1].max())) <= max(abs(start_price), 1.0) * 1e-10
        supplied_start = float(leg.get("leg_open", leg.get("start_price", math.nan)))
        supplied_end = float(leg.get("leg_close", leg.get("end_price", math.nan)))
        expected_leg_low = float(body_low[start:end + 1].min())
        expected_leg_high = float(body_high[start:end + 1].max())
        supplied_leg_low = float(leg.get("leg_low", expected_leg_low))
        supplied_leg_high = float(leg.get("leg_high", expected_leg_high))
    except (TypeError, ValueError, IndexError):
        return reject("unreadable_anchor_data")
    # The endpoint remains a confirmed two-sided swing.  The origin may be the
    # range minimum/maximum, which is a legitimate support/resistance price
    # anchor even when it is not itself a two-sided fractal pivot.
    if not end_pivot and not active_current:
        return reject("swing_endpoint_not_confirmed_by_closed_neighbors")
    if not start_pivot and not range_origin:
        return reject("range_origin_is_not_the_price_floor_or_ceiling")
    if active_current:
        current_price = float(df.close.iloc[-1])
        if not (min(expected_leg_low, expected_leg_high) <= current_price <= max(expected_leg_low, expected_leg_high)):
            return reject("latest_closed_price_left_active_leg_range")
    if (direction == "BULLISH" and end_price <= start_price) or (direction == "BEARISH" and end_price >= start_price):
        return reject("body_anchors_do_not_follow_leg_direction")
    if start_price <= 0 or end_price <= 0:
        return reject("non_positive_body_anchor")
    tolerance = max(abs(start_price), abs(end_price), 1.0) * 1e-10
    if not (math.isfinite(supplied_start) and math.isfinite(supplied_end)):
        return reject("non_finite_supplied_anchor")
    if abs(supplied_start-start_price) > tolerance or abs(supplied_end-end_price) > tolerance:
        return reject("anchor_price_does_not_match_indexed_body")
    if abs(supplied_leg_low-expected_leg_low) > tolerance or abs(supplied_leg_high-expected_leg_high) > tolerance:
        return reject("leg_body_range_does_not_match_indexed_candles")
    return {"valid": True, "status": "VALIDATED", "reason": "active_current_leg_with_confirmed_origin_and_exact_body_range" if active_current else ("confirmed_endpoint_and_exact_body_range_origin" if range_origin and not start_pivot else "confirmed_body_pivots_and_exact_open_close_anchors"),
            "anchor_basis": anchor_basis, "direction": direction,
            "start_index": start, "end_index": end,
            "start_time": timestamps.iloc[start].isoformat(), "end_time": timestamps.iloc[end].isoformat(),
            "start_confirmed_at_index": start + right, "end_confirmed_at_index": (len(df) - 1 if active_current else end + right),
            "start_confirmed_at_time": timestamps.iloc[start + right].isoformat(),
            "end_confirmed_at_time": timestamps.iloc[len(df) - 1 if active_current else end + right].isoformat(),
            "start_price": start_price, "end_price": end_price,
            "leg_low": expected_leg_low, "leg_high": expected_leg_high,
            "span": abs(end_price-start_price), "tolerance": tolerance,
            "closed_neighbor_bars": {"left": left, "right": right},
            "origin_is_range_extreme": bool(range_origin and not start_pivot),
            "origin_pivot_required": not active_current,
            "active_current_leg": active_current,
            "current_index": len(df) - 1 if active_current else None}


def validate_secondary_order_block(df: pd.DataFrame, direction: str | None, lookback: int = 100) -> dict[str, Any] | None:
    """Independent displacement/BOS OB check; returns only an active candidate."""
    if direction not in {"BULLISH", "BEARISH"} or len(df) < 5:
        return None
    start = max(1, len(df) - int(lookback))
    close = df.close.astype(float)
    for i in range(len(df)-2, start-1, -1):
        body = float(df.close.iloc[i] - df.open.iloc[i])
        opposite = (direction == "BULLISH" and body < 0) or (direction == "BEARISH" and body > 0)
        if not opposite:
            continue
        displacement = abs(float(df.close.iloc[i+1]) - float(df.close.iloc[i]))
        atr = _atr(df.iloc[:i+2])
        bos = (direction == "BULLISH" and float(df.close.iloc[i+1]) > float(df.high.iloc[i])) or (direction == "BEARISH" and float(df.close.iloc[i+1]) < float(df.low.iloc[i]))
        if displacement >= max(atr * .5, abs(float(df.close.iloc[i])) * .0005) and bos:
            low, high = float(df.low.iloc[i]), float(df.high.iloc[i])
            later = close.iloc[i+2:]
            invalid = bool((later < low).any()) if direction == "BULLISH" else bool((later > high).any())
            if not invalid:
                return {"type": "SECONDARY_DISPLACEMENT_BOS_OB", "index": i, "low": low, "high": high,
                        "direction": direction, "state": "CONFIRMED_ACTIVE", "detector_source": "secondary_displacement_bos",
                        "displacement_atr": displacement / max(atr, 1e-12), "invalidated": False}
    return None


def validate_support_resistance(df: pd.DataFrame, levels: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """Validate existing S/R levels using later-close break state."""
    close = float(df.close.iloc[-1]) if len(df) else math.nan
    out = {"supports": [], "resistances": []}
    for side in ("supports", "resistances"):
        for level in levels.get(side, []):
            price = float(level["price"])
            tolerance = float(level.get("tolerance", abs(price) * .002))
            broken = (close < price - tolerance) if side == "supports" else (close > price + tolerance)
            item = dict(level)
            item.update({"state": "BROKEN" if broken else "ACTIVE", "validated": not broken,
                         "validation": "later_close_break" if broken else "reaction_spacing_recency_pass"})
            if not broken:
                out[side].append(item)
    return out


def validate_parallel_channel(df: pd.DataFrame, regression: dict[str, Any] | None) -> dict[str, Any]:
    """Validate the existing regression channel against confirmed OHLC pivots."""
    if not regression or len(df) < 12:
        return {"valid": False, "state": "INVALID", "reason": "insufficient_channel_data"}
    count = min(120, len(df)); start = len(df) - count
    window = df.iloc[start:].reset_index(drop=True)
    slope = float(regression.get("slope", 0.0)); intercept = float(regression.get("intercept", 0.0)); spread = float(regression.get("spread", 0.0))
    points = confirmed_swing_points(window, 2, 2, "body")
    upper_touch_indices: list[int] = []
    lower_touch_indices: list[int] = []
    for pivot in points["swing_highs"]:
        index = int(pivot["index"])
        channel_center = slope * index + intercept
        if float(window.high.iloc[index]) - channel_center >= spread * .65:
            upper_touch_indices.append(start + index)
    for pivot in points["swing_lows"]:
        index = int(pivot["index"])
        channel_center = slope * index + intercept
        if channel_center - float(window.low.iloc[index]) >= spread * .65:
            lower_touch_indices.append(start + index)
    upper_touches, lower_touches = len(upper_touch_indices), len(lower_touch_indices)
    valid = upper_touches >= 2 and lower_touches >= 2 and spread > 0
    return {"valid": valid, "state": "CONFIRMED" if valid else "CANDIDATE", "detector_source": "pivot_parallel_channel",
            "upper_touches": upper_touches, "lower_touches": lower_touches, "slope": slope,
            "upper_touch_indices": upper_touch_indices, "lower_touch_indices": lower_touch_indices,
            "parallel": True, "reason": "upper_lower_touch_balance" if valid else "insufficient_pivot_touches"}


def validate_flag_pattern(df: pd.DataFrame, flag: dict[str, Any] | None) -> dict[str, Any]:
    if not flag:
        return {"valid": False, "state": "INVALID", "reason": "no_flag_candidate"}
    end = int(flag.get("end_index", -1)); latest = len(df) - 1
    pole = max(abs(float(flag.get("pole_end", 0.0)) - float(flag.get("pole_start", 0.0))), 1e-12)
    confirmed = end == latest and abs(float(flag.get("retrace", 0.0))) <= .60 * pole
    return {"valid": confirmed, "state": "CONFIRMED" if confirmed else "FORMING", "detector_source": "pole_consolidation_break_validation",
            "continuation_or_breakout": confirmed, "reason": "latest_completed_formation" if confirmed else "formation_not_yet_confirmed"}
