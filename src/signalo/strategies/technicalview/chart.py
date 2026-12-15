from __future__ import annotations

import json
import math
import re
import tempfile
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from signalo.paths import OUTPUTS_DIR, REPO_ROOT
PROJECT_ROOT = REPO_ROOT
from signalo.core.data_pipeline import CandleCrawler, _normalise_ohlcv  # noqa: E402
from signalo.core.timeframe_registry import next_higher_timeframe, normalize_timeframe, validate_binance_timeframe  # noqa: E402
from signalo.strategies.alirezastrategy.strategy_rules import (  # noqa: E402
    closed_candles_only,
    confirmed_swing_points,
    detect_htf_trend,
    detect_ltf_leg,
    detect_all_legs,
    calculate_leg_directional_fibonacci,
    build_provisional_fibonacci_preview,
    detect_active_custom_order_block,
    qualify_leg_interaction,
    FIB_RETRACEMENT_LEVELS,
    LEG_FIBONACCI_ORIENTATION,
    resample_ohlcv,
    timeframe_to_minutes,
)
from signalo.intelligence.structure_engine import analyze_structure  # noqa: E402
from signalo.strategies.alirezastrategy.structure_validation import (
    detect_secondary_leg, reconcile_leg, validate_secondary_order_block,
    validate_support_resistance, validate_parallel_channel, validate_flag_pattern,
    validate_leg_anchors,
)  # noqa: E402


@dataclass
class TechnicalViewRequest:
    symbol: str = "INJUSDT"
    timeframe: str = "5m"
    analysis_candles: int = 500
    chart_candles: int = 40
    market_type: str = "crypto"
    output_dir: str | None = None
    risk_profile: str = "medium"
    capital: float = 0.0
    use_ml: bool = True
    save_chart: bool = True
    save_report: bool | None = None
    simple_chart: bool = False


def _slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", str(text)).strip("_") or "asset"


def _crypto_symbol(symbol: str) -> str:
    value = symbol.strip().upper()
    if not value:
        raise ValueError("نام ارز نباید خالی باشد")
    # BTC/ETH are both common bare base symbols and quote assets. Treat the bare
    # ticker as a base (BTCUSDT/ETHUSDT), while preserving pairs such as ETHBTC.
    if not any(value.endswith(q) and len(value) > len(q)
               for q in ("USDT", "USDC", "BUSD", "BTC", "ETH", "FDUSD", "IRT", "IRR")):
        value += "USDT"
    return value


def _higher_timeframe(timeframe: str) -> str:
    return next_higher_timeframe(normalize_timeframe(timeframe))


def _swing_points(df: pd.DataFrame, left: int = 2, right: int = 2) -> tuple[list[int], list[int]]:
    """Visualization helper matching Alireza's confirmed 2-left/2-right pivot rule."""
    pivots = confirmed_swing_points(df, left, right, "body")
    return ([int(item["index"]) for item in pivots["swing_highs"]],
            [int(item["index"]) for item in pivots["swing_lows"]])


def _leg_chart_coordinates(leg: dict[str, Any] | None, visible_start_index: int,
                           total_candles: int | None = None) -> dict[str, Any] | None:
    """Map absolute candle indices to viewport x while preserving exact LEG prices/times.

    TechnicalView draws every LEG it can find, so a LEG whose origin is older
    than the visible window is still returned with a negative ``start_x`` and
    clipped by the caller.
    """
    if not leg or not leg.get("valid"):
        return None
    try:
        start_index, end_index = int(leg["start_index"]), int(leg["end_index"])
        start_price = float(leg["leg_open"] if leg.get("leg_open") is not None else leg["start_price"])
        end_price = float(leg["leg_close"] if leg.get("leg_close") is not None else leg["end_price"])
    except (KeyError, TypeError, ValueError):
        return None
    if (start_index < 0 or end_index <= start_index or
            (total_candles is not None and end_index >= int(total_candles)) or
            not np.isfinite([start_price, end_price]).all() or min(start_price, end_price) <= 0):
        return None
    c1, c2 = leg.get("c1") or {}, leg.get("c2") or {}
    start_time, end_time = c1.get("timestamp"), c2.get("timestamp")
    start_confirmed, end_confirmed = c1.get("confirmed_at_timestamp"), c2.get("confirmed_at_timestamp")
    times = pd.to_datetime([start_time, end_time, start_confirmed, end_confirmed], utc=True, errors="coerce")
    if (times.isna().any() or times[1] <= times[0] or
            times[2] < times[0] or times[3] < times[1]):
        return None
    return {
        "start_index": start_index, "end_index": end_index,
        "start_x": start_index - int(visible_start_index),
        "end_x": end_index - int(visible_start_index),
        "start_price": start_price, "end_price": end_price,
        "start_time": start_time, "end_time": end_time,
        "start_confirmed_at_time": start_confirmed, "end_confirmed_at_time": end_confirmed,
    }


def _cluster_levels(df: pd.DataFrame, swing_highs: list[int], swing_lows: list[int],
                    left: int = 2, right: int = 2, max_levels: int = 3) -> dict[str, list[dict[str, Any]]]:
    """Return active, reaction-confirmed S/R zones clustered over the full sample.

    A zone requires two separated confirmed reversals (three was overly restrictive
    for a 1000-bar sample). ATR-aware clustering avoids splitting normal market
    noise into many tiny price levels. A later decisive close invalidates the zone;
    a fresh confirmed rejection after that break can establish a new active zone.
    """
    if len(df) < left + right + 3:
        return {"supports": [], "resistances": []}
    close = float(df.close.iloc[-1])
    tr = pd.concat([
        (df.high - df.low).abs(),
        (df.high - df.close.shift()).abs(),
        (df.low - df.close.shift()).abs(),
    ], axis=1).max(axis=1)
    atr_values = tr.rolling(14, min_periods=1).mean().to_numpy(float)
    median_atr = float(np.nanmedian(atr_values))
    body = df[["open", "close"]].astype(float)
    body_high = body.max(axis=1).to_numpy()
    body_low = body.min(axis=1).to_numpy()

    def make_groups(indices: list[int], side: str) -> list[dict[str, Any]]:
        candidates: list[tuple[float, int, float]] = []
        for i in indices:
            # The shared body-pivot rule selects the event; the zone uses the
            # candle's actual traded wick extreme rather than a synthetic body level.
            price = float(df.low.iloc[i] if side == "support" else df.high.iloc[i])
            reaction_end = min(len(df), i + right + 1)
            after = df.close.astype(float).iloc[i+1:reaction_end]
            reaction_size = max(float(atr_values[i]) * 0.25, abs(price) * 0.0008)
            if after.empty:
                continue
            reversed_direction = (float(after.min()) <= price-reaction_size if side == "resistance"
                                  else float(after.max()) >= price+reaction_size)
            if reversed_direction:
                candidates.append((price, int(i), reaction_size))

        points = sorted(candidates, key=lambda x: x[0])
        groups: list[list[tuple[float, int, float]]] = []
        for point in points:
            tolerance = max(float(point[2]), median_atr * 0.60, abs(float(point[0])) * 0.004)
            # Compare against the group's center, not its last point, to prevent
            # chaining many distinct price levels into one broad zone.
            center = float(np.median([item[0] for item in groups[-1]])) if groups else math.nan
            group_tolerance = max(tolerance, median_atr * 0.60, abs(center) * 0.004) if groups else tolerance
            if not groups or abs(point[0] - center) > group_tolerance:
                groups.append([point])
            else:
                groups[-1].append(point)
        levels = []
        for group in groups:
            # Do not count repeated adjacent pivots from the same move as separate touches.
            events: list[tuple[float, int, float]] = []
            for event in sorted(group, key=lambda x: x[1]):
                if not events or event[1] - events[-1][1] >= left + right + 1:
                    events.append(event)
            if len(events) < 2:
                continue
            price = float(np.median([x[0] for x in events]))
            tolerance = max(median_atr * 0.60, abs(price) * 0.004)
            # Evaluate lifecycle chronologically. A clean rejection after an older
            # break is a new active zone; a break after the latest rejection kills it.
            breaks = np.flatnonzero((df.close.astype(float).to_numpy() > price + tolerance)
                                    if side == "resistance" else
                                    (df.close.astype(float).to_numpy() < price - tolerance))
            last_break = int(breaks[-1]) if len(breaks) else -1
            active_events = [event for event in events if event[1] > last_break]
            if len(active_events) < 2:
                continue
            first_touch = min(x[1] for x in active_events)
            last_touch = max(x[1] for x in active_events)
            if side == "support" and price > close + tolerance:
                continue
            if side == "resistance" and price < close - tolerance:
                continue
            levels.append({"price": price, "touches": len(active_events), "first_index": first_touch,
                           "last_index": last_touch, "age_bars": len(df)-1-last_touch,
                           "tolerance": tolerance,
                           "side": side, "state": "ACTIVE", "invalidated": False,
                           "method": "confirmed_2_left_2_right_reversal_cluster",
                           "minimum_reversals": 2, "last_break_index": last_break if last_break >= 0 else None})
        # Keep only structurally relevant zones: near the current price and at
        # most ``max_levels`` per side.  Without this every historical zone was
        # drawn, which stretched the price axis and squashed the candles.
        reach = max(abs(close) * 0.12, median_atr * 8)
        levels = [lv for lv in levels if abs(lv["price"] - close) <= reach]
        levels.sort(key=lambda item: (abs(close - item["price"]), -item["touches"], -item["last_index"]))
        levels = levels[:max_levels]
        levels.sort(key=lambda item: item["price"])
        return levels

    return {
        "supports": make_groups(swing_lows, "support"),
        "resistances": make_groups(swing_highs, "resistance"),
    }


OB_LOOKBACK_BARS = 120


def _active_order_block(df: pd.DataFrame, lookback: int = OB_LOOKBACK_BARS) -> dict[str, Any] | None:
    """Newest Alireza OB that is still active and recent enough to be relevant.

    Searching the whole 500-bar sample returned blocks that were 300+ bars old
    and drew a huge red band over the current candles; the search is bounded.
    """
    return detect_active_custom_order_block(df, lookback=min(len(df), int(lookback)))


def _channel(df: pd.DataFrame) -> dict[str, Any] | None:
    """Regression movement channel using the same center/spread idea as Alireza's chart."""
    count = min(120, len(df))
    if count < 12:
        return None
    start = len(df) - count
    x = np.arange(count, dtype=float)
    close = df.close.astype(float).to_numpy()[start:]
    slope, intercept = np.polyfit(x, close, 1)
    center = slope * x + intercept
    residual = close - center
    tr = pd.concat([
        (df.high - df.low).abs(),
        (df.high - df.close.shift()).abs(),
        (df.low - df.close.shift()).abs(),
    ], axis=1).max(axis=1)
    atr = float(tr.tail(14).mean())
    spread = max(float(np.std(residual) * 1.8), atr * 0.55, abs(float(close[-1])) * 1e-8)
    return {
        "start_index": start,
        "end_index": len(df) - 1,
        "slope": float(slope),
        "slope_pct_window": float(slope * max(count - 1, 1) / max(abs(float(close[-1])), 1e-12)),
        "intercept": float(intercept),
        "spread": spread,
        "center_at_last": float(center[-1]),
        "upper_at_last": float(center[-1] + spread),
        "lower_at_last": float(center[-1] - spread),
        "position": float(np.clip((close[-1] - (center[-1] - spread)) / (2 * spread), 0, 1)),
        "sample_bars": count,
    }


def _flag_pattern(df: pd.DataFrame) -> dict[str, Any] | None:
    """Heuristic bull/bear flag: directional pole then compact counter-slope consolidation."""
    n = len(df)
    if n < 24:
        return None
    close = df.close.astype(float).to_numpy()
    high = df.high.astype(float).to_numpy()
    low = df.low.astype(float).to_numpy()
    tr = pd.concat([
        (df.high - df.low).abs(),
        (df.high - df.close.shift()).abs(),
        (df.low - df.close.shift()).abs(),
    ], axis=1).max(axis=1).to_numpy()
    best: dict[str, Any] | None = None
    # Prefer the latest completed formation; inspect the full supplied history, not just visible bars.
    for end in range(n - 1, max(22, n - 121), -1):
        for width in (24, 30, 40, 50, 60):
            start = end - width + 1
            if start < 0:
                continue
            split = start + max(8, int(width * 0.65))
            pole_a = float(close[start])
            pole_b = float(close[split])
            pole = pole_b - pole_a
            atr_slice = float(np.nanmean(tr[max(0, start-13):split+1]))
            if not np.isfinite(atr_slice) or atr_slice <= 0 or abs(pole) < 1.5 * atr_slice:
                continue
            flag_x = np.arange(end - split + 1, dtype=float)
            flag_close = close[split:end+1]
            if len(flag_close) < 6:
                continue
            flag_slope = float(np.polyfit(flag_x, flag_close, 1)[0])
            retrace = float(flag_close[-1] - flag_close[0])
            pole_size = abs(pole)
            # Countertrend drift is bounded; strong continuation is not labelled a flag.
            if pole > 0:
                valid = retrace <= 0.05 * pole_size and retrace >= -0.60 * pole_size and flag_slope <= 0.20 * pole_size / len(flag_x)
                direction = "BULLISH FLAG"
            else:
                valid = retrace >= -0.05 * pole_size and retrace <= 0.60 * pole_size and flag_slope >= -0.20 * pole_size / len(flag_x)
                direction = "BEARISH FLAG"
            flag_range = float(np.max(high[split:end+1]) - np.min(low[split:end+1]))
            if not valid or flag_range > 0.75 * pole_size:
                continue
            item = {"start_index": start, "pole_end_index": split, "end_index": end,
                    "direction": direction, "pole_start": pole_a, "pole_end": pole_b,
                    "flag_slope": flag_slope, "retrace": retrace, "range": flag_range,
                    "flag_high": float(np.max(high[split:end+1])),
                    "flag_low": float(np.min(low[split:end+1])),
                    "state": "CONFIRMED" if end == n - 1 else "FORMING"}
            if best is None or end > best["end_index"]:
                best = item
            break
        if best is not None and best["end_index"] == end:
            break
    return best


def _technical_direction(structure: dict[str, Any], levels: dict[str, list[dict[str, Any]]],
                         channel: dict[str, Any] | None, current: float,
                         flag: dict[str, Any] | None) -> tuple[str, float, list[str]]:
    score = 0.0
    reasons: list[str] = []
    trend = structure.get("trend", "UNKNOWN")
    if trend == "BULLISH":
        score += 1.0
        reasons.append("confirmed swing structure bullish")
    elif trend == "BEARISH":
        score -= 1.0
        reasons.append("confirmed swing structure bearish")
    if channel:
        slope = channel["slope_pct_window"]
        if slope > 0.008:
            score += 0.4
            reasons.append("movement channel slopes upward")
        elif slope < -0.008:
            score -= 0.4
            reasons.append("movement channel slopes downward")
        score += 0.2 if channel["position"] >= 0.55 else -0.2 if channel["position"] <= 0.45 else 0.0
    supports = levels.get("supports", [])
    resistances = levels.get("resistances", [])
    nearest_support = min(supports, key=lambda x: current-float(x["price"])) if supports else None
    nearest_resistance = min(resistances, key=lambda x: float(x["price"])-current) if resistances else None
    support_distance = current-float(nearest_support["price"]) if nearest_support else math.inf
    resistance_distance = float(nearest_resistance["price"])-current if nearest_resistance else math.inf
    if np.isfinite(support_distance) and support_distance < resistance_distance * 0.65:
        score += 0.15
        reasons.append("closer to an active 3-reversal support")
    elif np.isfinite(resistance_distance) and resistance_distance < support_distance * 0.65:
        score -= 0.15
        reasons.append("closer to an active 3-reversal resistance")
    if flag:
        score += 0.25 if flag["direction"].startswith("BULLISH") else -0.25
        reasons.append(flag["direction"].lower())
    direction = "BULLISH" if score >= 0.55 else "BEARISH" if score <= -0.55 else "MIXED / NEUTRAL"
    return direction, float(score), reasons


def _detect_legs_any_direction(df: pd.DataFrame, htf_direction: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """TechnicalView draws every LEG, so it must not depend on the HTF trend label.

    ``detect_legs`` returns nothing when the HTF trend is RANGE/UNAVAILABLE.  In
    that case both directions are scanned and merged (newest end first, no
    duplicates).  When the HTF has a direction, that direction is scanned first
    and the opposite direction is still added, because a LEG against the HTF
    trend is still a LEG on the chart.
    """
    directions = [htf_direction] if htf_direction in {"BULLISH", "BEARISH"} else []
    directions += [d for d in ("BULLISH", "BEARISH") if d not in directions]
    merged: dict[tuple[int, int], dict[str, Any]] = {}
    primary: dict[str, Any] | None = None
    for direction in directions:
        result = detect_all_legs(df, direction)
        if primary is None or (result.get("legs") and not primary.get("legs")):
            primary = result
        for item in result.get("legs") or []:
            merged.setdefault((int(item["start_index"]), int(item["end_index"])), item)
    legs = sorted(merged.values(), key=lambda x: (int(x["end_index"]), int(x["start_index"])), reverse=True)
    primary = dict(primary or {"valid": False, "legs": []})
    primary["directions_scanned"] = directions
    primary["valid"] = bool(legs)
    return primary, legs


def _detect_context(df: pd.DataFrame, timeframe: str) -> dict[str, Any]:
    """Build the TechnicalView context.

    LEG policy (per the current specification):

    * every LEG that moved between a confirmed price floor and a confirmed
      price ceiling is detected, newest first, over **all** available closed
      candles (no candle-count window);
    * TechnicalView **draws every LEG** it finds inside the visible window;
    * TechnicalView **never draws Fibonacci**.  The Fibonacci block is reported
      as ``DISABLED_IN_TECHNICALVIEW`` and carries no levels.
    """
    timeframe = normalize_timeframe(timeframe)
    htf_name = _higher_timeframe(timeframe)
    try:
        htf = closed_candles_only(resample_ohlcv(df, htf_name), htf_name)
        htf_context = detect_htf_trend(htf)
    except Exception as exc:
        htf_context = {"trend": "UNKNOWN", "direction": "UNAVAILABLE", "reason": f"htf_unavailable:{type(exc).__name__}"}
    htf_direction = htf_context.get("direction", "UNAVAILABLE")
    all_legs_result, found_legs = _detect_legs_any_direction(df, htf_direction)
    # Only LEGs whose body anchors pass validation are kept for drawing.
    legs, rejected_legs = [], []
    for item in found_legs:
        candidate = dict(item); candidate["valid"] = True
        check = validate_leg_anchors(df, candidate)
        (legs if check.get("valid") else rejected_legs).append(item if check.get("valid") else
                                                                {**item, "rejection": check.get("reason")})
    if legs:
        leg = dict(legs[0])
        leg["valid"] = True
        for key, value in all_legs_result.items():
            if key in {"legs", "valid"}:
                continue
            leg.setdefault(key, value)
    else:
        leg = {k: v for k, v in all_legs_result.items() if k != "legs"}
        leg["valid"] = False
    secondary_leg = detect_secondary_leg(df, htf_direction)
    leg_reconciliation = reconcile_leg(leg, secondary_leg)
    leg_anchor_validation = validate_leg_anchors(df, leg)
    leg_interaction_qualification = (qualify_leg_interaction(df, leg)
                                     if leg.get("valid")
                                     else {"qualifies": False, "status": "BLOCKED",
                                           "reason": "NO_CONFIRMED_LEG", "contacts": []})
    # Reuse Alireza's spinning-top/connected-pair detector over the full dataset,
    # then keep the newest block that has not been invalidated by a later close.
    order_block = _active_order_block(df)
    secondary_ob = validate_secondary_order_block(df, leg.get("direction") if leg.get("valid") else htf_direction)
    structure = analyze_structure(df, lookback=3)
    swing_points = confirmed_swing_points(df, left=2, right=2, price_basis="body")
    swings_h = [int(item["index"]) for item in swing_points["swing_highs"]]
    swings_l = [int(item["index"]) for item in swing_points["swing_lows"]]
    levels = _cluster_levels(df, swings_h, swings_l)
    levels_validation = validate_support_resistance(df, levels)
    channel = _channel(df)
    channel_validation = validate_parallel_channel(df, channel)
    flag = _flag_pattern(df)
    flag_validation = validate_flag_pattern(df, flag)
    direction, score, reasons = _technical_direction(structure, levels, channel, float(df.close.iloc[-1]), flag)
    structure_direction = {"BULLISH": "BULLISH", "BEARISH": "BEARISH"}.get(structure.get("trend"), "NEUTRAL")
    leg_direction = leg.get("direction") if leg.get("valid") else None
    structure_conflict = bool(leg_direction and structure_direction != "NEUTRAL" and leg_direction != structure_direction)
    # The drawing gate is purely informational in TechnicalView: every LEG is
    # drawn, and a failed advisory gate only produces a note.
    gate_reasons = []
    if not leg.get("valid"):
        gate_reasons.append("primary_leg_not_confirmed")
    if leg.get("valid") and leg_reconciliation.get("status") != "CONFIRMED":
        gate_reasons.append("detector_consensus_not_confirmed")
    if leg.get("valid") and not leg_anchor_validation.get("valid"):
        gate_reasons.append("body_anchor_validation_failed")
    if leg.get("valid") and not leg_interaction_qualification.get("qualifies"):
        gate_reasons.append("required_market_reference_interaction_missing")
    leg_drawing_gate = {"allowed": bool(leg.get("valid") and leg_anchor_validation.get("valid")),
                        "status": "CONFIRMED" if not gate_reasons else "ADVISORY",
                        "reasons": gate_reasons,
                        "note": "technicalview_draws_every_leg_and_never_draws_fibonacci"}
    # Fibonacci is intentionally not drawn in TechnicalView.
    fibonacci = {"status": "DISABLED_IN_TECHNICALVIEW", "anchor": None, "levels": [],
                 "anchor_basis": "BODY_TO_BODY", "level_orientation": LEG_FIBONACCI_ORIENTATION,
                 "note": "Fibonacci is drawn only in AlirezaStrategy"}
    fibonacci_preview = None
    structure_status = {
        "support": "confirmed" if levels_validation.get("supports") else "not_found",
        "resistance": "confirmed" if levels_validation.get("resistances") else "not_found",
        "channel": ("confirmed" if channel_validation.get("valid") else
                    "provisional" if channel else "not_found"),
        "leg": "confirmed" if leg.get("valid") else "provisional" if leg.get("potential_leg") else "not_found",
        "fibonacci": "disabled_in_technicalview",
        "lag": "not_found",
        "flag": ("confirmed" if flag_validation.get("valid") else
                 "provisional" if flag else "not_found"),
    }
    return {
        "higher_timeframe": htf_name,
        "timeframe_registry": "BINANCE_SPOT_KLINE",
        "ltf_validation": validate_binance_timeframe(timeframe),
        "htf_validation": validate_binance_timeframe(htf_name),
        "htf_selection_reason": "strategy_defined_mapping_from_binance_registry",
        "htf_context": htf_context,
        "leg": leg,
        "legs": legs,
        "leg_count": len(legs),
        "rejected_legs": rejected_legs,
        "leg_search": {k: v for k, v in all_legs_result.items() if k not in {"legs", "price_extremes"}},
        "secondary_leg": secondary_leg,
        "leg_reconciliation": leg_reconciliation,
        "leg_anchor_validation": leg_anchor_validation,
        "leg_interaction_qualification": leg_interaction_qualification,
        "leg_drawing_gate": leg_drawing_gate,
        "fibonacci": fibonacci,
        "fibonacci_preview": fibonacci_preview,
        "structure_status": structure_status,
        "leg_conflict": leg_reconciliation.get("status") == "CONFLICT" or structure_conflict,
        "order_block": order_block,
        "secondary_order_block": secondary_ob,
        "order_block_reconciliation": {"status": "CONFIRMED" if order_block and secondary_ob else "MEDIUM" if order_block or secondary_ob else "INVALID", "existing": order_block, "secondary": secondary_ob},
        "structure": structure,
        "structure_conflict": structure_conflict,
        "structure_reconciliation": {"status": "CONFLICT" if structure_conflict else "AGREE", "leg_direction": leg_direction, "structure_direction": structure_direction},
        "swing_highs": swings_h,
        "swing_lows": swings_l,
        "swing_points": swing_points,
        "levels": levels,
        "levels_validation": levels_validation,
        "channel": channel,
        "channel_validation": channel_validation,
        "flag": flag,
        "flag_validation": flag_validation,
        "direction": direction,
        "direction_score": score,
        "direction_reasons": reasons,
    }


def _draw_chart(df: pd.DataFrame, chart_count: int, symbol: str, timeframe: str,
                context: dict[str, Any], prediction: dict[str, Any], source: str, path: Path,
                simple: bool = False) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Rectangle
    from matplotlib.lines import Line2D
    from PIL import Image

    shown = df.tail(chart_count).reset_index(drop=True)
    for col in ("open", "high", "low", "close"):
        shown[col] = pd.to_numeric(shown[col], errors="coerce")
    # Repair impossible OHLC (wick inside body) so a candle is never mis-drawn.
    shown["high"] = shown[["open", "high", "low", "close"]].max(axis=1)
    shown["low"] = shown[["open", "high", "low", "close"]].min(axis=1)
    start_global = len(df) - len(shown)
    n = len(shown)
    future = 12
    current = float(df.close.iloc[-1])
    ml_disabled = bool(prediction.get("disabled"))
    ml = prediction.get("prediction", {}).get("candle_1", {})
    ml_close = ml.get("close")
    ml_direction = ml.get("direction", "NEUTRAL")
    pred_end = float(ml_close) if ml_close is not None and np.isfinite(float(ml_close)) else current
    if prediction.get("direction") == "NO TRADE" and ml_direction == "NEUTRAL":
        ml_direction = "NO TRADE / NEUTRAL"

    all_y: list[float] = list(shown.high.astype(float)) + list(shown.low.astype(float))
    vis_low, vis_high = min(all_y), max(all_y)
    vis_span = max(vis_high - vis_low, abs(current) * 1e-5)
    # Only S/R zones close to the visible candles are drawn and allowed to widen the
    # axis; farther zones stay in the footer text so candles keep a readable scale.
    band_low, band_high = vis_low - 0.75 * vis_span, vis_high + 0.75 * vis_span
    raw_levels = context.get("levels_validation") or context["levels"]
    chart_levels = {key: [lv for lv in raw_levels.get(key, []) if band_low <= float(lv["price"]) <= band_high]
                    for key in ("supports", "resistances")}
    footer_levels = {key: list(raw_levels.get(key, [])) for key in ("supports", "resistances")}
    for key in ("supports", "resistances"):
        all_y.extend(float(item["price"]) for item in chart_levels[key])
    channel_validation = context.get("channel_validation") or {}
    ch = context.get("channel") if channel_validation.get("valid") and not simple else None
    if ch:
        for xg in (start_global, len(df)-1, len(df)+future):
            center = ch["slope"] * (xg - ch["start_index"]) + ch["intercept"]
            all_y.extend((center - ch["spread"], center, center + ch["spread"]))
    ob_ctx = context.get("order_block") if not simple else None
    if ob_ctx and float(ob_ctx["high"]) >= band_low and float(ob_ctx["low"]) <= band_high:
        all_y.extend((float(ob_ctx["low"]), float(ob_ctx["high"])))
    # Fibonacci is never drawn in TechnicalView, so it never influences the
    # price axis either.  Only LEGs whose two anchors are both inside the
    # viewport may extend the price axis; a LEG that starts before the window is
    # clipped instead of stretching the whole chart.
    if not simple:
        for item in context.get("legs") or []:
            if int(item.get("start_index", -1)) >= start_global and int(item.get("end_index", -1)) <= len(df) - 1:
                all_y.extend((float(item["leg_low"]), float(item["leg_high"])))
    all_y.append(pred_end)
    price_range = max(max(all_y) - min(all_y), abs(current) * 1e-5)
    pad = max(price_range * 0.09, abs(current) * 0.001)

    fig, ax = plt.subplots(figsize=(17, 10), facecolor="#0b1220")
    ax.set_facecolor("#0b1220")
    width = 0.62
    for i, row in shown.iterrows():
        o, h, l, c = (float(row[k]) for k in ("open", "high", "low", "close"))
        if not np.isfinite([o, h, l, c]).all():
            continue
        color = "#22c55e" if c >= o else "#ef476f"
        ax.vlines(i, l, h, color=color, linewidth=1.05, zorder=6)
        ax.add_patch(Rectangle((i-width/2, min(o, c)), width, max(abs(c-o), price_range*0.00015),
                               facecolor=color, edgecolor=color, linewidth=0.7, zorder=7))

    # Mark confirmed two-left/two-right swing pivots across the complete analysis data,
    # while showing markers only where their candles are actually in the viewport.
    if not simple:
        for idx in context["swing_highs"]:
            if start_global <= idx < len(df):
                local = idx - start_global
                pivot_y = float(df.high.iloc[idx])
                ax.scatter(local, pivot_y, marker="v", s=48, color="#fb923c", edgecolors="#111827", zorder=9)
                ax.annotate("SH", (local, pivot_y), xytext=(0, 7), textcoords="offset points",
                            ha="center", color="#fdba74", fontsize=7)
        for idx in context["swing_lows"]:
            if start_global <= idx < len(df):
                local = idx - start_global
                pivot_y = float(df.low.iloc[idx])
                ax.scatter(local, pivot_y, marker="^", s=48, color="#38bdf8", edgecolors="#111827", zorder=9)
                ax.annotate("SL", (local, pivot_y), xytext=(0, -13), textcoords="offset points",
                            ha="center", color="#7dd3fc", fontsize=7)

    # Latest confirmed support/resistance are found over all analysis candles, not the chart slice.
    for key, label, color in (
        ("supports", "SUPPORT", "#38bdf8"),
        ("resistances", "RESISTANCE", "#fb7185"),
    ):
        for level_no, level in enumerate(chart_levels[key], start=1):
            price = float(level["price"])
            first_x = int(level["first_index"])-start_global
            last_x = int(level["last_index"])-start_global
            left_x = max(-0.5, first_x)
            alpha = 0.68 if level_no > 1 else 0.95
            ax.hlines(price, left_x, n+future, colors=color, linestyles="--",
                      linewidth=min(2.0, 0.8 + 0.15 * int(level["touches"])),
                      alpha=alpha, zorder=1.5)
            short = "R" if key == "resistances" else "S"
            ax.annotate(f"{short}{level_no} {price:.8g} ×{level['touches']}",
                        (n+future-0.25, price), color=color, fontsize=7.7,
                        ha="right", va="bottom" if key == "resistances" else "top", zorder=6)

    # Alireza-style linear movement channel, fit over up to 120 full-history bars and projected
    # through the visible chart and blank future area.
    if ch:
        x0 = 0.0
        x1 = float(n + future)
        global_x0 = start_global + x0
        global_x1 = start_global + x1
        xg = np.linspace(global_x0, global_x1, 160)
        local_x = xg - start_global
        center = ch["slope"] * (xg-ch["start_index"]) + ch["intercept"]
        ax.plot(local_x, center, color="#fbbf24", lw=1.6, alpha=0.9, zorder=1)
        ax.plot(local_x, center+ch["spread"], color="#fbbf24", lw=1.0, ls="--", alpha=0.8, zorder=1)
        ax.plot(local_x, center-ch["spread"], color="#fbbf24", lw=1.0, ls="--", alpha=0.8, zorder=1)
        ax.fill_between(local_x, center-ch["spread"], center+ch["spread"], color="#fbbf24", alpha=0.055, zorder=0)

    # Draw EVERY LEG that exists, newest first. A LEG is a move between a
    # confirmed price floor and a confirmed price ceiling; nothing about it is
    # hidden by an advisory gate, and no Fibonacci level is drawn here.
    drawn_legs = 0
    for leg_item in ([] if simple else (context.get("legs") or [])):
        coordinates = _leg_chart_coordinates(leg_item, start_global, total_candles=len(df))
        if not coordinates:
            continue
        xa, xb = float(coordinates["start_x"]), float(coordinates["end_x"])
        if xb < 0 or xa > n - 1 or xb <= xa:
            continue  # LEG entirely outside the visible window
        ya, yb = float(leg_item["leg_open"]), float(leg_item["leg_close"])
        # Clip the LEG to the viewport by interpolating along the real LEG line,
        # so a LEG that starts before the window never distorts the price axis.
        if xa < 0:
            ya += (yb - ya) * ((0.0 - xa) / (xb - xa)); xa = 0.0
        if xb > n - 1:
            yb = ya + (yb - ya) * ((n - 1.0 - xa) / (xb - xa)); xb = n - 1.0
        newest = drawn_legs == 0
        fully_visible = bool(int(leg_item.get("start_index", -1)) >= start_global
                             and int(leg_item.get("end_index", -1)) <= len(df) - 1)
        leg_color = "#fde047" if newest else "#facc15"
        if fully_visible:
            ax.add_patch(Rectangle((xa - 0.42, float(leg_item["leg_low"])), max(xb - xa + 0.84, 0.5),
                                   max(float(leg_item["leg_high"]) - float(leg_item["leg_low"]), price_range * 0.001),
                                   facecolor=leg_color, edgecolor="#fde047",
                                   linewidth=1.6 if newest else 1.0,
                                   linestyle="-" if newest else "--",
                                   alpha=0.16 if newest else 0.08, zorder=5))
        ax.plot([xa, xb], [ya, yb], color=leg_color, lw=2.3 if newest else 1.5,
                marker="o", ms=5 if newest else 3,
                linestyle="-" if newest else "--", zorder=8)
        prefix = "LEG" if newest else f"LEG -{drawn_legs}"
        suffix = "" if fully_visible else " (origin before viewport)"
        ax.annotate(f"{prefix} START · {leg_item.get('start_label', 'PRICE FLOOR')}{suffix}\n{ya:.15g}",
                    (xa, ya), xytext=(4, -20), textcoords="offset points",
                    color="#fef08a", fontsize=7.5 if newest else 6.8, ha="left", zorder=9)
        ax.annotate(f"{prefix} END · {leg_item.get('end_label', 'PRICE CEILING')}\n{yb:.15g}",
                    (xb, yb), xytext=(-4 if xb > 8 else 6, 10), textcoords="offset points",
                    color="#fef08a", fontsize=7.5 if newest else 6.8,
                    ha="right" if xb > 8 else "left", zorder=9)
        drawn_legs += 1
    # A newest unconfirmed swing is shown as provisional context only.
    potential = None  # unconfirmed swings are not drawn: only valid detections appear
    if potential:
        try:
            p0, p1 = int(potential["start_index"]) - start_global, int(potential["end_index"]) - start_global
            y0, y1 = float(potential["start_price"]), float(potential["end_price"])
            if 0 <= p0 < n and 0 <= p1 < n and p1 > p0:
                lo, hi = sorted((y0, y1))
                ax.add_patch(Rectangle((p0-0.4, lo), p1-p0+0.8,
                                       max(hi-lo, price_range*0.002), facecolor="#f59e0b",
                                       edgecolor="#fbbf24", linewidth=1.4, linestyle=":",
                                       alpha=0.10, zorder=5))
                ax.plot([p0, p1], [y0, y1], color="#fbbf24", lw=2.0,
                        marker="o", ms=5, ls=":", zorder=8)
                ax.annotate(f"PROVISIONAL SWING · {potential.get('confirmation_bars_remaining', '?')} confirmation bar(s) remaining",
                            (p1, y1), xytext=(-5, -10), textcoords="offset points",
                            color="#fcd34d", fontsize=7.8, ha="right", zorder=9)
        except (KeyError, TypeError, ValueError):
            pass
    # Explicit statement: Fibonacci is intentionally absent from TechnicalView.
    gate_reasons = context.get("leg_drawing_gate", {}).get("reasons") or []
    if drawn_legs:
        note = f"{drawn_legs} LEG(s) drawn"
        ax.text(0.015, 0.94, note, transform=ax.transAxes, color="#e0f2fe", fontsize=8.2,
                va="top", ha="left",
                bbox={"facecolor": "#0c4a6e", "edgecolor": "#38bdf8", "boxstyle": "round,pad=0.35", "alpha": 0.9}, zorder=12)
    elif False:
        remaining = int(potential.get("confirmation_bars_remaining") or 0)
        ax.text(0.015, 0.94,
                f"PROVISIONAL SWING · final confirmation pending ({remaining} closed bars) · no LEG drawn yet",
                transform=ax.transAxes, color="#fde68a", fontsize=8.2, va="top", ha="left",
                bbox={"facecolor": "#78350f", "edgecolor": "#fbbf24", "boxstyle": "round,pad=0.35", "alpha": 0.92}, zorder=12)
    # nothing valid found -> nothing drawn (no placeholder banner)

    # Custom spinning-top OB rule from alirezastrategy.strategy_rules, search depth=50 LTF bars.
    ob = None if simple else context.get("order_block")
    if ob and not (float(ob["high"]) >= band_low and float(ob["low"]) <= band_high):
        ob = None  # block is far from the visible candles: report it in the footer only
    if ob:
        x_ob = int(ob["index"]) - start_global
        left = max(-0.5, x_ob-0.45)
        ax.add_patch(Rectangle((left, float(ob["low"])), n+future-left,
                               max(float(ob["high"])-float(ob["low"]), price_range*0.001),
                               facecolor="#ef4444", edgecolor="#f87171", linewidth=1.2,
                               alpha=0.19, zorder=2))
        age = len(df)-1-int(ob["index"])
        ax.annotate(f"ACTIVE CUSTOM OB · {ob.get('direction','')} · {age} bars ago",
                    (max(left, 0), float(ob["high"])), xytext=(4, 4), textcoords="offset points",
                    color="#fca5a5", fontsize=8, ha="left", va="bottom", zorder=9)

    # Flag detection is an optional independent pattern; no separate "lag" algorithm
    # exists in the source, so it is intentionally not inferred or drawn.
    flag = None if simple else context.get("flag")
    if flag and context.get("flag_validation", {}).get("valid") and flag.get("state") == "CONFIRMED" and flag["end_index"] >= start_global:
        x1, x2 = flag["start_index"]-start_global, flag["end_index"]-start_global
        pole_x, pole_y = flag["pole_end_index"]-start_global, flag["pole_end"]
        pole_y0 = float(flag["pole_start"])
        if x1 < 0 and pole_x > x1:  # pole starts before the window: clip along the real line
            pole_y0 += (pole_y - pole_y0) * ((0.0 - x1) / (pole_x - x1)); x1 = 0
        if pole_x >= 0:
            ax.plot([x1, pole_x], [pole_y0, pole_y], color="#c084fc", lw=2.2, zorder=6)
        y_left = float(df.close.iloc[flag["pole_end_index"]])
        y_right = y_left + flag["flag_slope"] * max(1, x2-pole_x)
        ax.plot([pole_x, x2], [y_left, y_right], color="#c084fc", lw=1.8, ls="--", zorder=6)
        flag_low = float(flag.get("flag_low", min(y_left, y_right)-flag["range"]*0.35))
        flag_high = float(flag.get("flag_high", flag_low+flag["range"]))
        ax.add_patch(Rectangle((pole_x-0.35, flag_low),
                               max(x2-pole_x, 0.8), max(flag_high-flag_low, price_range*0.003),
                               facecolor="#a855f7", edgecolor="#c084fc", alpha=0.10, zorder=1))
        ax.text(max(0, pole_x), max(y_left, y_right), flag["direction"], color="#d8b4fe", fontsize=8, va="bottom")

    # Empty future space is reserved after the last observed candle. The ML arrow is the only
    # projected directional marker and has its own explicit label and color.
    ax.axvline(n-0.5, color="#eab308", lw=1.4, alpha=0.95, zorder=2)
    ml_color = "#22d3ee"
    if ml_direction == "UP":
        ml_color = "#22d3ee"
    elif ml_direction == "DOWN":
        ml_color = "#f472b6"
    else:
        ml_color = "#94a3b8"
    ml_x0, ml_x1 = n+0.35, n+4.8
    if abs(pred_end-current) > max(abs(current)*1e-8, 1e-12):
        ax.annotate("", xy=(ml_x1, pred_end), xytext=(ml_x0, current),
                    arrowprops={"arrowstyle":"-|>", "color":ml_color, "lw":2.4, "mutation_scale":17}, zorder=10)
    else:
        ax.scatter([ml_x1], [pred_end], color=ml_color, marker="o", s=55, zorder=10)
    # The label sits above the arrow inside the axes (never beyond the right edge,
    # where it used to be clipped) and above S/R labels thanks to a high zorder.
    label_y = max(pred_end, current)
    prediction_label = "AI PREDICTION" if not ml_disabled else "AI PREDICTION DISABLED"
    ax.annotate(f"{prediction_label} · {ml_direction}\n{pred_end:.8g}",
                (ml_x0, label_y), xytext=(0, 16), textcoords="offset points",
                color=ml_color, fontsize=9.5, weight="bold", ha="left", va="bottom",
                bbox={"facecolor":"#0b1220", "edgecolor":ml_color, "boxstyle":"round,pad=0.3", "alpha":0.97},
                zorder=30, annotation_clip=False)
    ax.text(n+0.05, 0.985, "FUTURE · MODEL ARROW", transform=ax.get_xaxis_transform(),
            color=ml_color, fontsize=8, va="top")

    all_y.append(label_y + pad)  # headroom for the AI label
    low, high = min(all_y)-pad, max(all_y)+pad
    ax.set_xlim(-1, n+future)
    ax.set_ylim(low, high)
    ticks = np.unique(np.linspace(0, max(0, n-1), min(9, n), dtype=int))
    ax.set_xticks(ticks)
    ax.set_xticklabels([pd.to_datetime(shown.open_time.iloc[int(i)], utc=True).strftime("%m-%d %H:%M") for i in ticks],
                       rotation=20, ha="right", fontsize=8, color="#cbd5e1")
    ax.tick_params(axis="y", colors="#cbd5e1", labelsize=8)
    ax.grid(True, color="#334155", alpha=0.35, linewidth=0.6)
    ax.set_ylabel("Price", color="#cbd5e1")
    ax.set_title(f"{symbol} · {timeframe}  |  Last {n} candles shown · {len(df)} candles analyzed · {source}",
                 color="#f8fafc", fontsize=13, weight="bold", loc="left", pad=14)

    htf = context.get("htf_context", {})
    channel_text = (f"slope {ch['slope_pct_window']*100:+.2f}% / fit {ch['sample_bars']} bars" if ch else "unavailable")
    ob_text = (f"active block {ob.get('direction','')} ({len(df)-1-int(ob['index'])} bars ago)" if ob else
               "active block far from view" if ob_ctx else "—")
    flag_text = flag["direction"] if flag else "none"
    technical_line = context["direction"]
    support_text = ", ".join(format(x["price"], ".8g") for x in footer_levels["supports"]) or "—"
    resistance_text = ", ".join(format(x["price"], ".8g") for x in footer_levels["resistances"]) or "—"
    ax.text(0.012, 0.015,
            f"RULE-BASED DIRECTION: {technical_line}  |  HTF {context['higher_timeframe']}: {htf.get('trend','UNKNOWN')}  |  "
            f"S/R zones: {support_text} / {resistance_text}\n"
            f"OB: {ob_text}  |  FLAG: {flag_text}  |  CHANNEL: {channel_text}\n"
            f"{prediction_label} is separate from technical structure. Prediction confidence: {prediction.get('confidence',0):.1%}  |  "
            f"Future prices are model estimates, not realized candles.",
            transform=ax.transAxes, color="#e2e8f0", fontsize=8.5, va="bottom", ha="left",
            bbox={"facecolor":"#111827", "edgecolor":"#475569", "boxstyle":"round,pad=0.55", "alpha":0.95})

    legend = []
    if ch:
        legend.append(Line2D([0],[0], color="#fbbf24", lw=1.5, ls="--", label="Movement channel"))
    if chart_levels["supports"]:
        legend.append(Line2D([0],[0], color="#38bdf8", lw=1.5, ls="--", label="Support (≥2 reversals)"))
    if chart_levels["resistances"]:
        legend.append(Line2D([0],[0], color="#fb7185", lw=1.5, ls="--", label="Resistance (≥2 reversals)"))
    if drawn_legs:
        legend.append(Line2D([0],[0], color="#fde047", lw=2, label=f"LEG (price floor <-> price ceiling) x{drawn_legs}"))
    if flag and context.get("flag_validation", {}).get("valid") and flag.get("state") == "CONFIRMED" and flag["end_index"] >= start_global:
        legend.append(Line2D([0],[0], color="#a855f7", lw=2, label="Flag pattern"))
    if ml_disabled:
        legend.append(Line2D([0],[0], color="#94a3b8", lw=2, label="AI prediction disabled"))
    elif ml_direction == "UP":
        legend.append(Line2D([0],[0], color="#22d3ee", lw=2, label="AI prediction (UP)"))
    elif ml_direction == "DOWN":
        legend.append(Line2D([0],[0], color="#f472b6", lw=2, label="AI prediction (DOWN)"))
    else:
        legend.append(Line2D([0],[0], color="#94a3b8", lw=2, label="AI prediction (NEUTRAL)"))
    if legend:
        ax.legend(handles=legend, loc="upper left", ncol=4, framealpha=0.85, facecolor="#111827",
                  edgecolor="#475569", labelcolor="#e2e8f0", fontsize=7.6)
    fig.subplots_adjust(left=0.075, right=0.98, top=0.91, bottom=0.19)
    path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(path, dpi=160, facecolor=fig.get_facecolor())
    plt.close(fig)
    # Pillow normalization: final output is a predictable RGB PNG regardless of renderer mode.
    with Image.open(path) as image:
        image.convert("RGB").save(path, format="PNG", optimize=True)


def _simple_prediction_text(result: dict[str, Any]) -> str:
    p1 = result.get("prediction", {}).get("candle_1", {})
    tech = result.get("analysis", {}).get("technical", {})
    risk = result.get("risk", {})
    rows = [
        f"NewPredictor — {result.get('symbol')} / {result.get('timeframe')}",
        f"Decision: {result.get('direction')} | confidence: {float(result.get('confidence', 0)):.1%} | status: {result.get('status')}",
        f"Technical view: {tech.get('direction')} (score {float(tech.get('score', 0)):+.3f})",
        f"1-candle model forecast: {p1.get('direction', 'UNAVAILABLE')} | close {p1.get('close', 'N/A')} | model {p1.get('selected_model', 'N/A')}",
        f"2-candle model forecast: {result.get('prediction', {}).get('candle_2', {}).get('direction', 'UNAVAILABLE')} | close {result.get('prediction', {}).get('candle_2', {}).get('close', 'N/A')}",
        f"Confidence metrics: data quality {float(result.get('data_quality', {}).get('score', 0)):.1%} | risk {risk.get('level', 'N/A')} | ATR {risk.get('atr', 'N/A')}",
        f"Candles: {result.get('candles_used')} used / {result.get('candles_requested')} requested | source: {result.get('data_source')}",
    ]
    warnings = result.get("warnings") or []
    if warnings:
        rows.append("Warnings: " + ", ".join(map(str, warnings)))
    return "\n".join(rows)


def run_technical_view(request: TechnicalViewRequest | dict[str, Any]) -> dict[str, Any]:
    if isinstance(request, dict):
        request = TechnicalViewRequest(**request)
    if not 15 <= int(request.chart_candles) <= 300:
        raise ValueError("تعداد کندل قابل‌نمایش باید بین 15 و 300 باشد")
    if int(request.analysis_candles) < int(request.chart_candles):
        raise ValueError("تعداد کندل تحلیل باید حداقل برابر تعداد کندل‌های نمودار باشد")
    tf_validation = validate_binance_timeframe(request.timeframe)
    if not tf_validation["valid"]:
        raise ValueError("INVALID_TIMEFRAME")
    request.timeframe = tf_validation["canonical"]
    tf_minutes = timeframe_to_minutes(request.timeframe)
    if tf_minutes < 1:
        raise ValueError("تایم‌فریم باید حداقل یک دقیقه باشد")

    symbol = _crypto_symbol(request.symbol) if request.market_type.lower() in {"crypto", "cryptocurrency"} else request.symbol.strip()
    # Fetch one extra candle to ensure that a currently-forming bar can be removed while retaining N closed candles.
    raw = CandleCrawler(timeout=20).get_klines(request.market_type, symbol, request.timeframe, int(request.analysis_candles)+1)
    df = closed_candles_only(_normalise_ohlcv(raw), request.timeframe)
    df = df.tail(int(request.analysis_candles)).reset_index(drop=True)
    df.attrs.update(raw.attrs)
    if len(df) < int(request.chart_candles):
        raise RuntimeError(f"دادهٔ بستهٔ کافی دریافت نشد: {len(df)} کندل موجود است")
    if len(df) < 80:
        raise RuntimeError(f"NewPredictor برای پیش‌بینی معتبر حداقل 80 کندل لازم دارد؛ دریافت شد: {len(df)}")

    source = str(raw.attrs.get("data_source", "provider"))
    if request.use_ml:
        from signalo.strategies.market_predictor.engine import PredictionEngine, PredictionRequest  # noqa: E402
        prediction_engine = PredictionEngine(root=PROJECT_ROOT)
        with tempfile.TemporaryDirectory(prefix="technicalview_") as temp_dir:
            raw_path = Path(temp_dir) / "market_candles.csv"
            df.to_csv(raw_path, index=False)
            prediction_request = PredictionRequest(
                symbol=symbol,
                timeframe=request.timeframe,
                analysis_type="combined",
                candle_count=len(df),
                market_type=request.market_type,
                raw_csv=str(raw_path),
                risk_profile=request.risk_profile,
                capital=float(request.capital),
            )
            prediction = prediction_engine.predict(prediction_request)
    else:
        # Keep the report schema stable while avoiding predictor/model execution.
        current_price = float(df.close.iloc[-1])
        prediction = {
            "status": "DISABLED",
            "direction": "NO TRADE",
            "confidence": 0.0,
            "prediction": {
                "candle_1": {"direction": "NEUTRAL", "close": current_price},
                "candle_2": {"direction": "NEUTRAL", "close": current_price},
            },
            "disabled": True,
            "data_source": source,
        }

    # The predictor receives a temporary CSV to avoid fetching the same bars twice;
    # report the actual upstream provider used for that CSV in user-facing output.
    prediction["data_source"] = source
    prediction["input_transport"] = "temporary CSV written from provider-fetched candles"

    context = _detect_context(df, request.timeframe)
    structure_direction = context.get("direction", "MIXED / NEUTRAL")
    prediction_direction = prediction.get("direction", "NO TRADE")
    structure_side = "LONG" if structure_direction == "BULLISH" else "SHORT" if structure_direction == "BEARISH" else "NEUTRAL"
    prediction["structure_reconciliation"] = {
        "structure_direction": structure_side,
        "prediction_direction": prediction_direction,
        "status": "AGREE" if structure_side == prediction_direction else "CONFLICT" if structure_side != "NEUTRAL" and prediction_direction in {"LONG", "SHORT"} else "PARTIAL",
        "structure_conflict": structure_side != "NEUTRAL" and prediction_direction in {"LONG", "SHORT"} and structure_side != prediction_direction,
    }
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S_%f")[:-3] + "Z"
    out_dir = Path(request.output_dir) if request.output_dir else OUTPUTS_DIR / "technicalview"
    if not out_dir.is_absolute():
        out_dir = PROJECT_ROOT / out_dir
    save_report = bool(request.save_chart if request.save_report is None else request.save_report)
    if request.save_chart or save_report:
        out_dir.mkdir(parents=True, exist_ok=True)
    filename = (f"{_slug(symbol)}_{_slug(request.timeframe)}_view{len(df.tail(request.chart_candles))}_"
                f"analyzed{len(df)}_{stamp}.png")
    output_path = out_dir / filename
    if request.save_chart:
        _draw_chart(df, int(request.chart_candles), symbol, request.timeframe, context, prediction, source,
                    output_path, simple=bool(request.simple_chart))

    summary = _simple_prediction_text(prediction)
    report = {
        "symbol": symbol,
        "timeframe": request.timeframe,
        "analysis_candles_requested": int(request.analysis_candles),
        "analysis_candles_used": int(len(df)),
        "chart_candles": int(request.chart_candles),
        "data_source": source,
        "chart_path": str(output_path) if request.save_chart else "",
        "chart_status": "available" if request.save_chart else "deferred",
        "analysis_direction": context["direction"],
        "analysis_direction_score": context["direction_score"],
        "analysis_direction_reasons": context["direction_reasons"],
        "timeframe_registry": context["timeframe_registry"],
        "ltf_validation": context["ltf_validation"],
        "htf_validation": context["htf_validation"],
        "htf_selection_reason": context["htf_selection_reason"],
        "structure": context["structure"],
        "historical_support_resistance_levels": context["levels"],
        "support_resistance_validation": context["levels_validation"],
        "swing_points": context["swing_points"],
        "htf_context": context["htf_context"],
        "leg": context["leg"],
        "legs": context["legs"],
        "leg_count": context["leg_count"],
        "leg_search": context["leg_search"],
        "legs_chart_coordinates": [
            _leg_chart_coordinates(item, len(df) - int(request.chart_candles))
            for item in context["legs"]
        ],
        "secondary_leg": context["secondary_leg"],
        "leg_reconciliation": context["leg_reconciliation"],
        "leg_anchor_validation": context["leg_anchor_validation"],
        "leg_interaction_qualification": context["leg_interaction_qualification"],
        "leg_drawing_gate": context["leg_drawing_gate"],
        "leg_chart_coordinates": _leg_chart_coordinates(context.get("leg"), len(df)-int(request.chart_candles)),
        "fibonacci_drawn": False,
        "fibonacci_policy": "Fibonacci is drawn only in AlirezaStrategy; TechnicalView draws every LEG and no Fibonacci levels.",
        "fibonacci": context["fibonacci"],
        "fibonacci_preview": context["fibonacci_preview"],
        "fibonacci_for_chart": context["fibonacci"],
        "leg_conflict": context["leg_conflict"],
        "order_block": context["order_block"],
        "secondary_order_block": context["secondary_order_block"],
        "order_block_reconciliation": context["order_block_reconciliation"],
        "channel_validation": context["channel_validation"],
        "flag_pattern": context["flag"],
        "flag_validation": context["flag_validation"],
        "structure_status": context["structure_status"],
        "structure_conflict": context["structure_conflict"],
        "structure_reconciliation": context["structure_reconciliation"],
        "prediction_structure_reconciliation": prediction["structure_reconciliation"],
        "newpredictor": prediction,
        "newpredictor_text": summary,
        "generated_at_utc": stamp,
    }
    report_path = output_path.with_suffix(".json")
    report["report_path"] = str(report_path) if save_report else ""
    if save_report:
        # Exclude fitted sklearn models by persisting only their public output fields (predict already omits model objects).
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    return report
