"""Rule-based AlirezaStrategy primitives.

The module deliberately keeps detection separate from trade management.  HTF is
used only for context/direction; all setup primitives are detected on LTF.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict
from hashlib import sha1
from typing import Any
import math
import numpy as np
import pandas as pd
from signalo.core.timeframe_registry import (
    BINANCE_INTERVALS,
    compare_timeframes,
    normalize_timeframe,
    resolve_binance_timeframe,
    validate_binance_timeframe,
)
try:  # package import
    from .leg_definition import (
        LEG_DEFINITION,
        PRICE_CEILING,
        PRICE_FLOOR,
        confirmed_price_extremes,
        detect_latest_leg,
        detect_legs,
        travels_between_floor_and_ceiling,
    )
except ImportError:  # flat import (scripts executed from inside the package)
    from leg_definition import (
        LEG_DEFINITION,
        PRICE_CEILING,
        PRICE_FLOOR,
        confirmed_price_extremes,
        detect_latest_leg,
        detect_legs,
        travels_between_floor_and_ceiling,
    )


DEFAULT_CONFIG = {
    # Compatibility key; the actual source of truth is Binance's registry.
    "timeframe_hierarchy": BINANCE_INTERVALS,
    "max_hierarchy_steps": 3,
    "connection_epsilon": 0.0,
    "body_max_ratio": 0.30,
    "body_min_ratio": 0.05,
    "shadow_min_mult": 1.0,
    "shadow_balance": 0.40,
    "center_min": 0.25,
    "center_max": 0.75,
    "atr_period": 14,
    "atr_filter_enabled": False,
    "atr_min_mult": 0.5,
    "base_risk": 0.005,
    "ob_mult": 2.0,
    "fib_levels": (50.0, 61.8, 78.6),
    # Legacy junction convention is only applicable if selected swing anchors
    # are adjacent; OB search remains independent either way.
    "junction_offset": -1,
    # DEPRECATED / IGNORED.  The candle-count limit on the LEG search was
    # removed on purpose: the detector now scans every available closed candle
    # from the newest bar backwards.  The key is kept only so that old callers
    # and saved configs keep loading.
    "leg_search_windows": (),
    # Pivot confirmation window.  This is part of the *definition* of a price
    # ceiling/floor (TradingView ta.pivothigh/ta.pivotlow semantics) and is NOT
    # a candle-count limit on the LEG search.
    "leg_pivot_left": 2,
    "leg_pivot_right": 2,
    # DEPRECATED / IGNORED: the origin pivot is searched over all history.
    "leg_pivot_lookback": None,
    # A bullish/bearish leg must show positive close-to-close net progress.
    # Optional stricter directionality/ATR gates default to disabled.
    "leg_min_directionality_ratio": 0.50,
    "leg_min_atr_mult": 1.0,
    # ZigZag-style minimum movement gate.  1.5% is deliberately below the
    # commonly cited 5% starting point so normal 4h crypto legs are not erased.
    "leg_min_reversal_pct": 0.012,
    "leg_min_duration_bars": 3,
    "leg_min_directional_candle_ratio": 0.0,
    # Advisory-only reference interaction.  When False (default) a missing
    # S/R, channel or OB touch is reported as a warning but never replaces the
    # newest LEG with an older one and never blocks the chart/Fibonacci.
    "leg_require_interaction": False,
    # newest (rule 4): pick the most recent floor↔ceiling leg that contains
    # the latest closed price (largest end index, then largest start index).
    # largest_in_viewport remains available explicitly: largest displacement
    # among legs whose origin is inside the chart viewport.
    "leg_selection_mode": "newest",
    # Also scan legs aligned with the LTF channel direction when it differs
    # from HTF; the longer of the two viewport candidates wins.
    "leg_also_scan_channel_direction": True,
    "leg_channel_direction_lookback": 40,
    "leg_max_active_retracement": 1.0,
    "leg_allow_unconfirmed_endpoint": False,
    "show_potential_leg_preview": False,
    # Advisory-only detector consensus.  Same rationale as above.
    "leg_require_consensus": False,
    "leg_interaction_lookback": 300,
    "leg_interaction_price_windows": (25, 50, 100, 300),
    "leg_channel_lookback": 120,
    "leg_touch_tolerance_atr": 0.15,
    "max_internal_retracements": None,
    # Deprecated compatibility setting; a 25-bar breakout is not required for
    # a confirmed swing high/low and this value is no longer used.
    "leg_breakout_lookback": 25,
    # AlirezaStrategy chart viewport: last N newest candles (default 70).
    "chart_candles": 70,
}

# Complete chart scale from the user specification.  Trade entries intentionally
# remain limited to DEFAULT_CONFIG["fib_levels"].
FIB_RETRACEMENT_LEVELS = (0.0, 23.6, 38.2, 50.0, 61.8, 78.6, 100.0)
# The "golden pocket" band, shaded on the AlirezaStrategy chart.
GOLDEN_FIB_LEVELS = (61.8, 78.6)
LEG_FIBONACCI_ORIENTATION = "0_PERCENT_AT_LEG_END_100_PERCENT_AT_LEG_START"


def cfg(config: dict[str, Any] | None = None) -> dict[str, Any]:
    out = dict(DEFAULT_CONFIG)
    if config:
        out.update(config)
    return out


def timeframe_to_minutes(value: str) -> float:
    resolved = resolve_binance_timeframe(value)
    if not resolved.valid:
        raise ValueError("INVALID_TIMEFRAME")
    # Kept as a minutes-returning compatibility API for pandas code. Calendar
    # month ordering and validation use registry rank, never this approximation.
    fixed_minutes = {
        "1s": 1 / 60, "1m": 1, "2m": 2, "3m": 3, "5m": 5,
        "15m": 15, "30m": 30, "1h": 60, "2h": 120, "4h": 240,
        "6h": 360, "8h": 480, "12h": 720, "1d": 1440, "3d": 4320,
        "1w": 10080, "1M": 43200,
    }
    return float(fixed_minutes[resolved.value])


def closed_candles_only(df: pd.DataFrame, timeframe: str, now: Any | None = None) -> pd.DataFrame:
    """Keep only candles whose full timeframe has elapsed at ``now``.

    Many exchange kline APIs include the currently-forming bar. Treating it as a
    confirmed candle can move the selected LEG/Fibonacci during the same bar.
    The interval boundary is derived from ``open_time`` and the requested
    timeframe, so this also works when a CSV has no reliable ``close_time``.
    """
    x = df.copy()
    if x.empty:
        x.attrs.update(df.attrs)
        x.attrs["excluded_unclosed_candles"] = 0
        return x.reset_index(drop=True)
    x["open_time"] = pd.to_datetime(x["open_time"], utc=True, errors="coerce")
    if now is None:
        cutoff = pd.Timestamp.now(tz="UTC")
    else:
        cutoff = pd.Timestamp(now)
        cutoff = cutoff.tz_localize("UTC") if cutoff.tzinfo is None else cutoff.tz_convert("UTC")
    canonical = normalize_timeframe(timeframe)
    if canonical == "1M":
        close_boundary = x["open_time"].map(lambda value: value + pd.DateOffset(months=1) if pd.notna(value) else value)
    else:
        interval = pd.to_timedelta(timeframe_to_minutes(canonical), unit="m")
        close_boundary = x["open_time"] + interval
    is_closed = x["open_time"].notna() & (close_boundary <= cutoff)
    excluded = int((~is_closed).sum())
    out = x.loc[is_closed].copy().reset_index(drop=True)
    out.attrs.update(df.attrs)
    out.attrs["excluded_unclosed_candles"] = excluded
    return out


def validate_timeframe_relationship(ltf: str, htf: str, config: dict[str, Any] | None = None) -> dict[str, Any]:
    c = cfg(config)
    ltf_info, htf_info = validate_binance_timeframe(ltf), validate_binance_timeframe(htf)
    if not ltf_info["valid"] or not htf_info["valid"]:
        return {"valid": False, "status": "INVALID_TIMEFRAME", "reason": "INVALID_TIMEFRAME",
                "ltf": ltf_info["timeframe"], "htf": htf_info["timeframe"],
                "ltf_validation": ltf_info, "htf_validation": htf_info}
    steps = int(htf_info["rank"] - ltf_info["rank"])
    valid = compare_timeframes(ltf_info["canonical"], htf_info["canonical"]) < 0 and 1 <= steps <= int(c["max_hierarchy_steps"])
    return {"valid": valid, "status": "VALID" if valid else "INVALID_TIMEFRAME_RELATIONSHIP",
            "reason": "valid" if valid else "htf_must_be_higher_and_near_ltf",
            "ltf": ltf_info["canonical"], "htf": htf_info["canonical"],
            "ltf_minutes": timeframe_to_minutes(ltf_info["canonical"]),
            "htf_minutes": timeframe_to_minutes(htf_info["canonical"]),
            "hierarchy_steps": steps, "hierarchy_known": True,
            "ltf_validation": ltf_info, "htf_validation": htf_info,
            "registry": "BINANCE_SPOT_KLINE"}


def resample_ohlcv(df: pd.DataFrame, timeframe: str) -> pd.DataFrame:
    """Aggregate complete time buckets with OHLCV semantics; never invent rows."""
    canonical = normalize_timeframe(timeframe)
    minutes = timeframe_to_minutes(canonical)
    if canonical != "1M" and (minutes < 1 or minutes % 1):
        raise ValueError("resampling requires a whole-minute timeframe")
    x = df.copy()
    x["open_time"] = pd.to_datetime(x["open_time"], utc=True, errors="coerce")
    x = x.dropna(subset=["open_time"]).set_index("open_time").sort_index()
    rule = "MS" if canonical == "1M" else f"{int(minutes)}min"
    agg = {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}
    for col in ("quote_volume", "num_trades", "taker_buy_base_volume", "taker_buy_quote_volume"):
        if col in x.columns: agg[col] = "sum"
    out = x.resample(rule, label="left", closed="left").agg(agg).dropna(subset=["open", "high", "low", "close"]).reset_index()
    out["close_time"] = out["open_time"].map(
        lambda value: value + pd.DateOffset(months=1) if canonical == "1M" else value + pd.to_timedelta(int(minutes), unit="m")
    )
    out.attrs["resampled_from"] = "LTF"
    return out


def _direction(row: pd.Series, tolerance: float = 0.0) -> str:
    delta = float(row["close"]) - float(row["open"])
    if abs(delta) <= tolerance:
        return "DOJI"
    return "BULLISH" if delta > 0 else "BEARISH"


def atr(df: pd.DataFrame, period: int = 14) -> float:
    if df.empty:
        return 0.0
    close = df["close"].astype(float)
    tr = pd.concat([(df["high"] - df["low"]).abs(), (df["high"] - close.shift()).abs(), (df["low"] - close.shift()).abs()], axis=1).max(axis=1)
    value = tr.tail(period).mean()
    return float(value) if pd.notna(value) else float(tr.mean())


def detect_htf_trend(df: pd.DataFrame, lookback: int = 3) -> dict[str, Any]:
    """Detect context trend from confirmed swings on HTF only."""
    if len(df) < 2 * lookback + 3:
        return {"trend": "UNKNOWN", "direction": "UNAVAILABLE", "swings": [], "reason": "insufficient_htf_candles"}
    highs, lows = df["high"].astype(float).to_numpy(), df["low"].astype(float).to_numpy()
    swing_highs, swing_lows = [], []
    for i in range(lookback, len(df) - lookback):
        if highs[i] > max(highs[i - lookback:i]) and highs[i] > max(highs[i + 1:i + lookback + 1]):
            swing_highs.append((i, highs[i]))
        if lows[i] < min(lows[i - lookback:i]) and lows[i] < min(lows[i + 1:i + lookback + 1]):
            swing_lows.append((i, lows[i]))
    labels = []
    for values, kind in ((swing_highs, "HIGH"), (swing_lows, "LOW")):
        for pos, (idx, price) in enumerate(values):
            label = "INITIAL" if pos == 0 else (("HH" if price > values[pos - 1][1] else "LH") if kind == "HIGH" else ("HL" if price > values[pos - 1][1] else "LL"))
            labels.append({"index": int(idx), "price": float(price), "kind": kind, "label": label, "confirmed_at_index": int(idx + lookback)})
    recent = labels[-8:]
    bullish = sum(x["label"] in {"HH", "HL"} for x in recent)
    bearish = sum(x["label"] in {"LH", "LL"} for x in recent)
    trend = "BULLISH" if bullish >= 2 and bullish > bearish else "BEARISH" if bearish >= 2 and bearish > bullish else "RANGE"
    return {"trend": trend, "direction": trend if trend in {"BULLISH", "BEARISH"} else "UNAVAILABLE", "swings": recent, "swing_highs": len(swing_highs), "swing_lows": len(swing_lows), "lookback": lookback}


def validate_leg_connection(c1: pd.Series, c2: pd.Series, epsilon: float = 0.0) -> bool:
    return abs(float(c1["close"]) - float(c2["open"])) <= float(epsilon)


def _body_highs(df: pd.DataFrame) -> pd.Series:
    return df[["open", "close"]].astype(float).max(axis=1)


def _body_lows(df: pd.DataFrame) -> pd.Series:
    return df[["open", "close"]].astype(float).min(axis=1)


def confirmed_swing_points(
    df: pd.DataFrame,
    left: int = 2,
    right: int = 2,
    price_basis: str = "body",
) -> dict[str, list[dict[str, Any]]]:
    """Return deterministic, right-confirmed pivots with both wick and body data.

    Thin compatibility wrapper over
    :func:`alirezastrategy.leg_definition.confirmed_price_extremes`, which is the
    single canonical implementation of the price-ceiling / price-floor rule used
    by the strategy, the independent validator and TechnicalView.

    Equal-price plateaus select their first bar: the left comparison is strict
    and the right comparison is inclusive.  The pivot bar and the bar at which
    it becomes knowable are recorded separately to support live-safe auditing.
    """
    extremes = confirmed_price_extremes(df, left, right, price_basis)
    return {
        "swing_highs": [{**item, "kind": "HIGH"} for item in extremes["ceilings"]],
        "swing_lows": [{**item, "kind": "LOW"} for item in extremes["floors"]],
    }


def detect_price_extremes(df: pd.DataFrame, left: int = 2, right: int = 2) -> dict[str, list[dict[str, Any]]]:
    """Public helper: every confirmed price ceiling and price floor on the LTF."""
    return confirmed_price_extremes(df, left, right, "body")


def detect_ltf_leg(
    df: pd.DataFrame,
    htf_direction: str,
    epsilon: float = 0.0,
    lookback: int | tuple[int, ...] | None = None,
    config: dict[str, Any] | None = None,
    require_interaction: bool = False,
) -> dict[str, Any]:
    """Detect the strategy LTF LEG that moved between a price floor and a ceiling.

    Built on :mod:`alirezastrategy.leg_definition`:

    1. Every confirmed **price ceiling** (swing high) and **price floor**
       (swing low) is detected first, from candle open/close bodies.
    2. The scan walks all available closed candles; ``lookback`` is ignored.
    3. A candidate is accepted only when it truly travels between a price floor
       and a price ceiling and its close-to-close path makes net progress in the
       HTF direction.
    4. Among legs that contain the latest closed price, the default selection
       (``leg_selection_mode="newest"``) picks the **newest** leg (largest end
       index, then largest start index).  ``"largest_in_viewport"`` and
       ``"longest_of_five_newest"`` remain available explicitly.
    5. When ``leg_also_scan_channel_direction`` is enabled (default), legs
       aligned with the LTF regression-channel direction are also scanned so
       a clear visual leg is not missed; selection among all scanned
       candidates still follows the configured selection mode (newest by
       default).
    6. ``require_interaction`` is advisory only and never replaces the selected
       LEG with an older one.
    """
    del epsilon, lookback  # intentionally unused: no candle-count limit any more
    c = cfg(config)
    leg_config = dict(c)
    if require_interaction:
        # Advisory only; see point 5 above.
        leg_config["leg_require_interaction"] = True
    result = detect_latest_leg(df, htf_direction, leg_config)
    if not result.get("valid"):
        return result
    leg = dict(result)
    leg["leg_definition"] = LEG_DEFINITION
    leg["candle_count_limit_removed"] = True
    leg["search_scope"] = "ALL_AVAILABLE_CLOSED_CANDLES"
    leg.setdefault(
        "selection_priority",
        leg.get("selection_pool_rule")
        or "LARGEST_FLOOR_TO_CEILING_LEG_IN_VIEWPORT_CONTAINING_LATEST_CLOSED_PRICE",
    )
    if require_interaction:
        qualification = qualify_leg_interaction(df, leg, config=c)
        leg["interaction_qualification"] = qualification
        leg["interaction_advisory_only"] = True
        if not qualification.get("qualifies"):
            leg["advisory_warnings"] = ["leg_did_not_touch_a_pre_existing_market_reference"]
    return leg


def detect_all_legs(
    df: pd.DataFrame,
    htf_direction: str,
    config: dict[str, Any] | None = None,
    max_legs: int | None = None,
) -> dict[str, Any]:
    """Return every LEG between a price floor and a price ceiling (TechnicalView)."""
    return detect_legs(df, htf_direction, cfg(config), newest_first=False, max_legs=max_legs)


def golden_fibonacci_band(fib_levels: list[dict[str, Any]]) -> dict[str, float] | None:
    """Return the low/high price of the golden (61.8%-78.6%) retracement band."""
    prices = {round(float(item["level"]), 1): float(item["price"])
              for item in fib_levels or [] if item.get("price") is not None}
    found = [prices[level] for level in GOLDEN_FIB_LEVELS if level in prices]
    if len(found) != len(GOLDEN_FIB_LEVELS):
        return None
    low, high = min(found), max(found)
    return {"low": float(low), "high": float(high),
            "levels": list(GOLDEN_FIB_LEVELS),
            "label": "GOLDEN FIB ZONE (61.8%-78.6%)"}


def is_spinning_top(row: pd.Series, config: dict[str, Any] | None = None, atr_value: float | None = None) -> bool:
    c = cfg(config); o, h, l, close = map(float, (row["open"], row["high"], row["low"], row["close"]))
    range_ = h - l
    if range_ <= 0: return False
    body, top, bottom = abs(close - o), max(o, close), min(o, close)
    upper, lower = h - top, bottom - l
    ratio = body / range_
    if ratio > c["body_max_ratio"] or ratio < c["body_min_ratio"]: return False
    if upper < c["shadow_min_mult"] * body or lower < c["shadow_min_mult"] * body: return False
    if min(upper, lower) / max(upper, lower) < c["shadow_balance"]: return False
    center = (((top + bottom) / 2) - l) / range_
    if not c["center_min"] <= center <= c["center_max"]: return False
    if c["atr_filter_enabled"] and atr_value is not None and range_ < c["atr_min_mult"] * atr_value: return False
    return True


def find_junction_candle(df: pd.DataFrame, c1_index: int, c2_index: int, config: dict[str, Any] | None = None) -> dict[str, Any] | None:
    c = cfg(config)
    if c2_index != c1_index + 1:
        return None
    idx = c1_index + int(c["junction_offset"])
    if idx < 0 or idx >= len(df):
        return None
    row = df.iloc[idx]
    return {"index": int(idx), "timestamp": str(row["open_time"]), "relation": "immediately_preceding_c1", "ambiguous_consecutive_pair": True, "open": float(row["open"]), "high": float(row["high"]), "low": float(row["low"]), "close": float(row["close"])}


def detect_custom_order_block(df: pd.DataFrame, junction: dict[str, Any] | None, config: dict[str, Any] | None = None, lookback: int = 50) -> dict[str, Any] | None:
    """Return an LTF spinning-top custom OB from the requested recent window (50 by default)."""
    c = cfg(config)
    start = max(0, len(df) - int(lookback))
    candidates = []
    if junction and start <= int(junction["index"]) < len(df):
        candidates.append(int(junction["index"]))
    # Also scan the complete recent LTF window.  A spinning top is associated
    # with a connected, same-direction pair immediately after it (or before it).
    candidates.extend(range(len(df) - 1, start - 1, -1))
    seen = set()
    for idx in candidates:
        if idx in seen or idx < 0 or idx >= len(df):
            continue
        seen.add(idx)
        row = df.iloc[idx]
        if not is_spinning_top(row, config, atr(df, c["atr_period"])):
            continue
        for left, right in ((idx + 1, idx + 2), (idx - 2, idx - 1)):
            if left < 0 or right >= len(df):
                continue
            a, b = df.iloc[left], df.iloc[right]
            da, db = _direction(a), _direction(b)
            if da == db and da in {"BULLISH", "BEARISH"} and validate_leg_connection(a, b, c["connection_epsilon"]):
                if c.get("junction_offset", -1) == -1 and idx == int((junction or {"index": -999})["index"]):
                    relation = "immediately_preceding_c1"
                else:
                    relation = "spinning_top_adjacent_to_connected_ltf_leg"
                return {"type": "CUSTOM_OB_LTF_SPINNING_TOP", "label": "CUSTOM OB / LTF SPINNING TOP", "index": idx, "timestamp": str(row["open_time"]), "low": float(row["low"]), "high": float(row["high"]), "timeframe_role": "LTF", "search_window": int(lookback), "relation": relation, "associated_leg_indices": [left, right]}
    return None


def detect_active_custom_order_block(
    df: pd.DataFrame,
    config: dict[str, Any] | None = None,
    lookback: int | None = None,
) -> dict[str, Any] | None:
    """Return the newest uninvalidated custom OB for chart context, independent of setup gates."""
    if df is None or df.empty:
        return None
    work = df.copy().reset_index(drop=True)
    source = df.reset_index(drop=True)
    window = min(len(work), max(1, int(lookback or len(work))))
    for _ in range(len(work)):
        ob = detect_custom_order_block(work, None, config, lookback=window)
        if not ob:
            return None
        idx = int(ob["index"])
        pair = [int(x) for x in ob.get("associated_leg_indices", [])]
        bullish = bool(pair and float(source.close.iloc[pair[-1]]) > float(source.open.iloc[pair[-1]]))
        later = source.close.astype(float).iloc[idx+1:]
        invalidated = bool((later < float(ob["low"])).any()) if bullish else bool((later > float(ob["high"])).any())
        if not invalidated:
            result = dict(ob)
            result.update({"direction": "BULLISH" if bullish else "BEARISH", "active": True,
                           "state": "ACTIVE", "invalidated": False, "search_window": window})
            return result
        # Mask the broken spinning-top body so the same detector can reveal an older OB.
        low, high = float(work.low.iloc[idx]), float(work.high.iloc[idx])
        work.loc[idx, "open"], work.loc[idx, "close"] = low, high
    return None


def calculate_fibonacci(
    leg_open: float,
    leg_close: float,
    levels=(50.0, 61.8, 78.6),
    *,
    direction: str | None = None,
) -> list[dict[str, float]]:
    """Return conventional retracement prices from the LEG end toward its start.

    This legacy calculation remains the basis for configured trade-entry levels.
    Chart callers that want levels ordered from the LEG origin to its endpoint
    should use :func:`calculate_leg_directional_fibonacci` instead.
    """
    return _calculate_fibonacci_levels(leg_open, leg_close, levels, direction=direction, from_start=False)


def calculate_leg_directional_fibonacci(
    leg_open: float,
    leg_close: float,
    levels=FIB_RETRACEMENT_LEVELS,
    *,
    direction: str | None = None,
) -> list[dict[str, float]]:
    """Return chart retracement levels for a LEG drawn from its start to its end.

    Same orientation as TradingView's Fib Retracement tool when dragged from
    the LEG start to the LEG end: 0% sits on the LEG END (the extreme) and 100%
    on the LEG START (the origin).  Level L is therefore ``end - L% * span``,
    exactly the formula used for the trade-entry levels, so the golden zone
    (61.8%-78.6%) is the pull-back pocket and contains the entry levels.
    """
    return _calculate_fibonacci_levels(leg_open, leg_close, levels, direction=direction, from_start=False)


def _calculate_fibonacci_levels(
    leg_open: float,
    leg_close: float,
    levels,
    *,
    direction: str | None,
    from_start: bool,
) -> list[dict[str, float]]:
    start, end = float(leg_open), float(leg_close)
    if not math.isfinite(start) or not math.isfinite(end) or start <= 0 or end <= 0 or start == end:
        raise ValueError("FIBONACCI_REQUIRES_FINITE_POSITIVE_DISTINCT_BODY_ANCHORS")
    if direction is not None:
        if direction not in {"BULLISH", "BEARISH"}:
            raise ValueError("FIBONACCI_REQUIRES_VALID_HTF_DIRECTION")
        if (direction == "BULLISH" and end <= start) or (direction == "BEARISH" and end >= start):
            raise ValueError("FIBONACCI_ANCHOR_ORDER_MISMATCHES_HTF_DIRECTION")
    span = end - start
    result: list[dict[str, float]] = []
    seen: set[float] = set()
    for raw_level in levels:
        level = float(raw_level)
        if not math.isfinite(level) or not 0.0 <= level <= 100.0:
            raise ValueError("FIBONACCI_RETRACEMENT_LEVEL_MUST_BE_BETWEEN_0_AND_100_INCLUSIVE")
        if level in seen:
            continue
        seen.add(level)
        price = float(start + (level / 100.0) * span) if from_start else float(end - (level / 100.0) * span)
        if not math.isfinite(price) or price <= 0:
            raise ValueError("INVALID_FIBONACCI_PRICE")
        result.append({"level": level, "price": price})
    if not result:
        raise ValueError("FIBONACCI_REQUIRES_AT_LEAST_ONE_LEVEL")
    return result


def build_provisional_fibonacci_preview(potential_leg: dict[str, Any] | None) -> dict[str, Any] | None:
    """Build chart-only Fibonacci levels for a pending swing; never a trade signal."""
    if not potential_leg or potential_leg.get("valid") or potential_leg.get("state") != "POTENTIAL":
        return None
    direction = potential_leg.get("direction")
    start_price = float(potential_leg["start_price"])
    end_price = float(potential_leg["end_price"])
    levels = calculate_leg_directional_fibonacci(start_price, end_price, FIB_RETRACEMENT_LEVELS, direction=direction)
    for item in levels:
        item.update({
            "direction": direction,
            "start_index": int(potential_leg["start_index"]),
            "end_index": int(potential_leg["end_index"]),
            "provisional": True,
        })
    return {
        "status": "PROVISIONAL_PREVIEW_ONLY",
        "trade_eligible": False,
        "anchor_basis": "BODY_TO_BODY",
        "level_orientation": LEG_FIBONACCI_ORIENTATION,
        "direction": direction,
        "anchor": {
            "start_index": int(potential_leg["start_index"]),
            "end_index": int(potential_leg["end_index"]),
            "start_price": start_price,
            "end_price": end_price,
        },
        "confirmation_bars_remaining": int(potential_leg.get("confirmation_bars_remaining") or 0),
        "levels": levels,
    }


def build_leg_fibonacci_chart(leg: dict[str, Any], htf_direction: str) -> dict[str, Any]:
    """Build a chart-only retracement anchored to the exact confirmed LEG endpoints.

    The caller-supplied HTF direction MUST match the selected LEG's own
    direction: a retracement drawn against the traded direction would invert
    the golden-zone entries, so the mismatch is refused loudly instead of
    being silently re-anchored.
    """
    if not leg.get("valid"):
        raise ValueError("FIBONACCI_REQUIRES_VALIDATED_LEG")
    leg_direction = leg.get("direction")
    if leg_direction not in {"BULLISH", "BEARISH"} or htf_direction != leg_direction:
        raise ValueError("FIBONACCI_DIRECTION_MUST_MATCH_HTF_AND_LEG")
    start_index, end_index = int(leg["start_index"]), int(leg["end_index"])
    if start_index >= end_index:
        raise ValueError("FIBONACCI_ANCHOR_INDICES_MUST_SPAN_LEG_START_TO_END")
    start_price, end_price = float(leg["leg_open"]), float(leg["leg_close"])
    levels = calculate_leg_directional_fibonacci(start_price, end_price, FIB_RETRACEMENT_LEVELS, direction=leg_direction)
    c1, c2 = leg.get("c1") or {}, leg.get("c2") or {}
    return {
        "status": "VALIDATED",
        "direction": leg_direction,
        "level_orientation": LEG_FIBONACCI_ORIENTATION,
        "anchor": {
            "start_index": start_index,
            "end_index": end_index,
            "start_time": c1.get("timestamp"),
            "end_time": c2.get("timestamp"),
            "start_confirmed_at_index": c1.get("confirmed_at_index", leg.get("start_confirmed_at_index")),
            "end_confirmed_at_index": c2.get("confirmed_at_index", leg.get("end_confirmed_at_index")),
            "start_confirmed_at_time": c1.get("confirmed_at_timestamp", leg.get("start_confirmed_at_timestamp")),
            "end_confirmed_at_time": c2.get("confirmed_at_timestamp", leg.get("end_confirmed_at_timestamp")),
            "start_price": start_price,
            "end_price": end_price,
            "start_label": leg.get("start_label"),
            "end_label": leg.get("end_label"),
            "anchor_basis": "BODY_TO_BODY",
        },
        "levels": levels,
    }


def check_fib_ob_overlap(fib_levels: list[dict[str, float]], custom_ob: dict[str, Any] | None) -> list[dict[str, Any]]:
    for item in fib_levels:
        price = float(item["price"])
        item["ob_overlap"] = bool(custom_ob and float(custom_ob["low"]) <= price <= float(custom_ob["high"]))
    return fib_levels


def build_setup_id(symbol: str, htf: str, ltf: str, c1_timestamp: str, c2_timestamp: str) -> str:
    raw = f"{symbol}|{htf}|{ltf}|{c1_timestamp}|{c2_timestamp}"
    digest = sha1(raw.encode("utf-8")).hexdigest()[:12]
    return f"{symbol}_{htf}_{ltf}_{digest}"


def calculate_entry_risk(fib_levels: list[dict[str, Any]], base_risk: float = 0.005, ob_mult: float = 2.0) -> list[dict[str, Any]]:
    for item in fib_levels:
        item["risk_fraction"] = float(base_risk * (ob_mult if item.get("ob_overlap") else 1.0))
        item["risk_percent"] = item["risk_fraction"] * 100.0
        item["order_type"] = "BUY LIMIT" if item.get("direction") == "BULLISH" else "SELL LIMIT"
    return fib_levels


def calculate_stop_loss(direction: str, leg_low: float, leg_high: float) -> float:
    return float(leg_low if direction == "BULLISH" else leg_high)


def calculate_position_size(balance: float | None, risk_fraction: float, entry: float, stop_loss: float, value_per_point: float | None = None) -> dict[str, Any]:
    if balance is None or value_per_point is None:
        return {"status": "unavailable", "reason": "balance_and_value_per_point_required", "size": None}
    distance = abs(float(entry) - float(stop_loss))
    if distance <= 0 or float(value_per_point) <= 0:
        return {"status": "unavailable", "reason": "invalid_stop_distance_or_value_per_point", "size": None}
    return {"status": "available", "size": float(float(balance) * float(risk_fraction) / (distance * float(value_per_point))), "value_per_point": float(value_per_point)}


def calculate_average_entry(entries: list[dict[str, Any]]) -> float | None:
    active = [x for x in entries if x.get("active") and x.get("position_size") is not None]
    denom = sum(float(x["position_size"]) for x in active)
    return float(sum(float(x["price"]) * float(x["position_size"]) for x in active) / denom) if denom else None


def calculate_rr_levels(average_entry: float, stop_loss: float, direction: str) -> dict[str, float]:
    r = abs(float(average_entry) - float(stop_loss))
    sign = 1.0 if direction == "BULLISH" else -1.0
    return {"R": r, "one_R": float(average_entry + sign * r), "two_R": float(average_entry + sign * 2 * r)}


def place_limit_orders(setup_id: str, fib_levels: list[dict[str, Any]], stop_loss: float) -> list[dict[str, Any]]:
    return [{"order_id": f"{setup_id}_{int(x['level']*10)}", "setup_id": setup_id, "type": x["order_type"], "price": x["price"], "risk_fraction": x["risk_fraction"], "stop_loss": stop_loss, "status": "PENDING"} for x in fib_levels]


def cancel_pending_orders(orders: list[dict[str, Any]], setup_id: str) -> list[dict[str, Any]]:
    for order in orders:
        if order.get("setup_id") == setup_id and order.get("status") == "PENDING": order["status"] = "CANCELLED"
    return orders


def invalidate_setup(setup: dict[str, Any], current_price: float) -> dict[str, Any]:
    if not setup.get("filled_entries") and ((setup.get("direction") == "BULLISH" and current_price < setup.get("leg_open", math.inf)) or (setup.get("direction") == "BEARISH" and current_price > setup.get("leg_open", -math.inf))):
        setup["setup_state"] = "INVALIDATED"
        setup["invalidation_reason"] = "price_crossed_leg_open_before_fill"
        setup["orders"] = cancel_pending_orders(setup.get("orders", []), setup["setup_id"])
        setup["lifecycle"] = ["DETECTED", "INVALIDATED", "CANCELLED"]
    return setup


def manage_trade(direction: str, entries: list[dict[str, Any]], stop_loss: float, price: float, setup_id: str) -> dict[str, Any]:
    active = [x for x in entries if x.get("active")]
    avg = calculate_average_entry(entries)
    if avg is None: return {"state": "ORDERS_PLACED", "average_entry": None, "R": None, "action": "WAIT"}
    rr = calculate_rr_levels(avg, stop_loss, direction)
    one_r_hit = price >= rr["one_R"] if direction == "BULLISH" else price <= rr["one_R"]
    two_r_hit = price >= rr["two_R"] if direction == "BULLISH" else price <= rr["two_R"]
    if two_r_hit:
        return {"state": "CLOSED", "average_entry": avg, **rr, "action": "CLOSE_POSITION", "setup_id": setup_id}
    if one_r_hit and len(active) > 1:
        return {"state": "MANAGED", "average_entry": avg, **rr, "action": "RISK_FREE", "new_stop_loss": avg, "setup_id": setup_id}
    if one_r_hit:
        return {"state": "MANAGED", "average_entry": avg, **rr, "action": "TRAILING_STOP", "setup_id": setup_id}
    return {"state": "PARTIALLY_FILLED" if active else "ORDERS_PLACED", "average_entry": avg, **rr, "action": "HOLD", "setup_id": setup_id}


def qualify_leg_interaction(
    df: pd.DataFrame,
    leg: dict[str, Any],
    custom_ob: dict[str, Any] | None = None,
    config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Qualify a confirmed LEG only when its candles interact with prior structure.

    References are built strictly from candles before the selected LEG starts:
    confirmed body swing S/R, a projected regression channel, a prior order
    block, and prior rolling/full-history body highs/lows. Candle-body contact
    counts as a touch; a close crossing the reference is recorded as a break.
    """
    c = cfg(config)
    if not leg.get("valid"):
        return {"qualifies": False, "status": "BLOCKED", "reason": "NO_CONFIRMED_LEG", "contacts": []}
    start_idx = int(leg.get("start_index", -1))
    end_idx = int(leg.get("end_index", -1))
    if start_idx < 0 or end_idx < start_idx or end_idx >= len(df):
        return {"qualifies": False, "status": "BLOCKED", "reason": "INVALID_LEG_INDICES", "contacts": []}

    left = max(1, int(c.get("leg_pivot_left", 2)))
    right = max(1, int(c.get("leg_pivot_right", 2)))
    lookback = max(1, int(c.get("leg_interaction_lookback", 300)))
    channel_lookback = max(12, int(c.get("leg_channel_lookback", 120)))
    touch_atr = max(0.0, float(c.get("leg_touch_tolerance_atr", 0.15)))
    pre_leg = df.iloc[:start_idx]
    atr_before_leg = atr(df.iloc[:start_idx + 1], int(c.get("atr_period", 14)))
    contacts: list[dict[str, Any]] = []

    def tolerance_for(price: float) -> float:
        return max(atr_before_leg * touch_atr, abs(price) * 0.0005, 1e-12)

    def first_level_contact(price: float, tolerance: float, from_index: int = start_idx) -> tuple[str, int] | None:
        for idx in range(max(start_idx, from_index), end_idx + 1):
            row = df.iloc[idx]
            low, high = min(float(row["open"]), float(row["close"])), max(float(row["open"]), float(row["close"]))
            close = float(row["close"])
            previous_close = float(df.iloc[idx - 1]["close"]) if idx > 0 else float(row["open"])
            broke_up = previous_close <= price + tolerance and close > price + tolerance
            broke_down = previous_close >= price - tolerance and close < price - tolerance
            if broke_up:
                return "BROKEN_UP", idx
            if broke_down:
                return "BROKEN_DOWN", idx
            if low <= price + tolerance and high >= price - tolerance:
                return "TOUCHED", idx
        return None

    def add_level_contact(reference_type: str, price: float, side: str, metadata: dict[str, Any] | None = None) -> None:
        tolerance = tolerance_for(price)
        contact = first_level_contact(price, tolerance)
        if contact is None:
            return
        event, idx = contact
        item = {
            "reference_type": reference_type,
            "side": side,
            "reference_price": float(price),
            "event": event,
            "index": int(idx),
            "time": str(df.iloc[idx].get("open_time", idx)),
            "tolerance": float(tolerance),
        }
        if metadata:
            item.update(metadata)
        contacts.append(item)

    # Active confirmed swing highs/lows known before the LEG begins.
    pivot_floor = max(left, start_idx - lookback)
    pivot_stop = min(start_idx - right, len(df) - right)
    seen_pivots: list[tuple[str, float]] = []
    for idx in range(pivot_floor, max(pivot_floor, pivot_stop)):
        left_rows = df.iloc[idx - left:idx]
        right_rows = df.iloc[idx + 1:idx + right + 1]
        if len(left_rows) != left or len(right_rows) != right:
            continue
        candidates = []
        high = float(max(df.open.iloc[idx], df.close.iloc[idx]))
        low = float(min(df.open.iloc[idx], df.close.iloc[idx]))
        left_high, right_high = _body_highs(left_rows), _body_highs(right_rows)
        left_low, right_low = _body_lows(left_rows), _body_lows(right_rows)
        if high > float(left_high.max()) and high > float(right_high.max()):
            candidates.append(("SWING_RESISTANCE", "resistance", high))
        if low < float(left_low.min()) and low < float(right_low.min()):
            candidates.append(("SWING_SUPPORT", "support", low))
        for reference_type, side, price in candidates:
            tolerance = tolerance_for(price)
            key = (side, round(price, 10))
            if key in seen_pivots:
                continue
            seen_pivots.append(key)
            confirmed_at = idx + right
            later_closes = df.close.astype(float).iloc[confirmed_at + 1:start_idx]
            broken_before_leg = (
                bool((later_closes > price + tolerance).any()) if side == "resistance"
                else bool((later_closes < price - tolerance).any())
            )
            if not broken_before_leg:
                add_level_contact(reference_type, price, side, {"pivot_index": int(idx), "confirmed_at_index": int(confirmed_at)})

    # A regression channel fitted only to pre-LEG closes; test both projected edges.
    if len(pre_leg) >= 12:
        prefix = pre_leg.tail(channel_lookback)
        y = prefix.close.astype(float).to_numpy()
        x = np.arange(len(prefix), dtype=float)
        try:
            slope, intercept = np.polyfit(x, y, 1)
            residual = y - (slope * x + intercept)
            channel_atr = atr(prefix, int(c.get("atr_period", 14)))
            spread = max(float(np.std(residual) * 1.8), channel_atr * 0.55, abs(float(y[-1])) * 1e-8)
            prefix_start = start_idx - len(prefix)
            channel_tolerance = max(atr_before_leg * touch_atr, abs(float(y[-1])) * 0.0005, 1e-12)
            for edge_name, sign in (("CHANNEL_UPPER", 1.0), ("CHANNEL_LOWER", -1.0)):
                for idx in range(start_idx, end_idx + 1):
                    edge_price = float(slope * (idx - prefix_start) + intercept + sign * spread)
                    previous_close = float(df.iloc[idx - 1]["close"]) if idx > 0 else float(df.iloc[idx]["open"])
                    previous_edge = float(slope * (idx - 1 - prefix_start) + intercept + sign * spread)
                    close = float(df.iloc[idx]["close"])
                    low = min(float(df.iloc[idx]["open"]), float(df.iloc[idx]["close"]))
                    high = max(float(df.iloc[idx]["open"]), float(df.iloc[idx]["close"]))
                    broke = ((previous_close <= previous_edge + channel_tolerance and close > edge_price + channel_tolerance)
                             or (previous_close >= previous_edge - channel_tolerance and close < edge_price - channel_tolerance))
                    touched = low <= edge_price + channel_tolerance and high >= edge_price - channel_tolerance
                    if broke or touched:
                        event = "BROKEN_UP" if broke and close > edge_price else "BROKEN_DOWN" if broke else "TOUCHED"
                        contacts.append({"reference_type": edge_name, "side": "upper" if sign > 0 else "lower",
                                         "reference_price": edge_price, "event": event, "index": int(idx),
                                         "time": str(df.iloc[idx].get("open_time", idx)),
                                         "tolerance": float(channel_tolerance), "channel_lookback": int(len(prefix))})
                        break
        except (ValueError, np.linalg.LinAlgError):
            pass

    # An order block is usable only if a later candle in this LEG revisits its zone.
    if custom_ob and custom_ob.get("low") is not None and custom_ob.get("high") is not None:
        ob_index = int(custom_ob.get("index", start_idx - 1))
        contact_from = max(start_idx, ob_index + 1)
        for idx in range(contact_from, end_idx + 1):
            row = df.iloc[idx]
            body_low = min(float(row["open"]), float(row["close"]))
            body_high = max(float(row["open"]), float(row["close"]))
            if body_low <= float(custom_ob["high"]) and body_high >= float(custom_ob["low"]):
                contacts.append({"reference_type": "ORDER_BLOCK", "side": custom_ob.get("direction", "zone"),
                                 "reference_price": (float(custom_ob["low"]) + float(custom_ob["high"])) / 2.0,
                                 "zone_low": float(custom_ob["low"]), "zone_high": float(custom_ob["high"]),
                                 "event": "ORDER_BLOCK_HIT", "index": int(idx),
                                 "time": str(row.get("open_time", idx)), "order_block_index": ob_index})
                break

    # Rolling and full-history highs/lows that existed before this LEG began.
    if not pre_leg.empty:
        configured_windows = c.get("leg_interaction_price_windows", (25, 50, 100, 300))
        try:
            windows = sorted({int(value) for value in configured_windows if int(value) > 0})
        except (TypeError, ValueError):
            windows = [25, 50, 100, 300]
        price_references: list[tuple[str, str, float, int]] = []
        for window in windows:
            sample = pre_leg.tail(window)
            price_references.append((f"PRIOR_PRICE_HIGH_{window}", "resistance", float(_body_highs(sample).max()), len(sample)))
            price_references.append((f"PRIOR_PRICE_LOW_{window}", "support", float(_body_lows(sample).min()), len(sample)))
        price_references.extend((
            ("PRIOR_PRICE_HIGH_ALL", "resistance", float(_body_highs(pre_leg).max()), len(pre_leg)),
            ("PRIOR_PRICE_LOW_ALL", "support", float(_body_lows(pre_leg).min()), len(pre_leg)),
        ))
        seen_prices: list[tuple[str, float]] = []
        for reference_type, side, price, sample_size in price_references:
            if any(old_side == side and abs(old_price - price) <= max(tolerance_for(price), tolerance_for(old_price))
                   for old_side, old_price in seen_prices):
                continue
            seen_prices.append((side, price))
            add_level_contact(reference_type, price, side, {"lookback_bars": int(sample_size)})

    # Keep the audit payload compact while retaining one or more contact proofs.
    contacts.sort(key=lambda item: (item.get("index", end_idx + 1), item["reference_type"]))
    unique_contacts: list[dict[str, Any]] = []
    seen_contacts: set[tuple[str, int, float]] = set()
    for item in contacts:
        key = (str(item["reference_type"]), int(item["index"]), round(float(item["reference_price"]), 10))
        if key not in seen_contacts:
            unique_contacts.append(item)
            seen_contacts.add(key)
    unique_contacts = unique_contacts[:12]
    qualifies = bool(unique_contacts)
    return {
        "qualifies": qualifies,
        "status": "QUALIFIED" if qualifies else "UNQUALIFIED",
        "reason": "prior_market_reference_interaction" if qualifies else "no_prior_sr_channel_order_block_or_price_extreme_interaction",
        "rule": "at_least_one_touch_or_break_of_pre_leg_support_resistance_channel_order_block_or_price_extreme",
        "direction": leg.get("direction"),
        "start_index": start_idx,
        "end_index": end_idx,
        "contact_count": len(unique_contacts),
        "criteria_met": sorted({item["reference_type"] for item in unique_contacts}),
        "primary_contact": unique_contacts[0] if unique_contacts else None,
        "contacts": unique_contacts,
        "touch_tolerance_atr": touch_atr,
        "reference_lookback_bars": lookback,
    }


def build_rule_setup(df: pd.DataFrame, symbol: str, htf: str, ltf: str, htf_df: pd.DataFrame, config: dict[str, Any] | None = None, balance: float | None = None, value_per_point: float | None = None) -> dict[str, Any]:
    c = cfg(config); relation = validate_timeframe_relationship(ltf, htf, c)
    if not relation["valid"]: return {"valid": False, "setup_state": "INVALID_TIMEFRAME_RELATIONSHIP", "timeframe_validation": relation}
    htf_context = detect_htf_trend(htf_df)
    # The strategy basis is the newest floor↔ceiling LEG that still contains
    # the latest closed price (leg_selection_mode=newest).  Reference-
    # interaction qualification is advisory and cannot hide or replace it.
    leg = detect_ltf_leg(df, htf_context.get("direction"), c["connection_epsilon"], None, c, require_interaction=True)
    # Keep the existing detector as the primary candidate and add an
    # independent swing/ATR validator.  Reconciliation is auditable and does
    # not silently overwrite either detector's raw result.
    try:
        from .structure_validation import detect_secondary_leg, reconcile_leg, validate_leg_anchors
    except ImportError:
        from structure_validation import detect_secondary_leg, reconcile_leg, validate_leg_anchors
    secondary_leg = detect_secondary_leg(df, htf_context.get("direction"), c)
    leg_reconciliation = reconcile_leg(leg, secondary_leg)
    leg_anchor_validation = validate_leg_anchors(df, leg, c)
    if not leg.get("valid"):
        # OB detection stays independent of the LEG: preserve a qualifying
        # spinning-top OB found in the most recent 50 LTF candles, but never
        # let it manufacture a LEG/entry/Fibonacci setup.
        custom_ob = detect_custom_order_block(df, None, c, lookback=50)
        return {"valid": False, "setup_state": "INVALID", "reason": "NO LEG FOUND", "no_leg_found": True, "timeframe_validation": relation, "htf_context": htf_context, "leg": leg, "secondary_leg": secondary_leg, "leg_reconciliation": leg_reconciliation, "leg_anchor_validation": leg_anchor_validation, "leg_qualification": {"qualifies": False, "status": "BLOCKED", "reason": "NO_CONFIRMED_LEG", "contacts": []}, "custom_ob": custom_ob, "custom_ob_status": "FOUND_NO_VALID_LEG" if custom_ob else "NOT_FOUND_IN_LAST_50_LTF_CANDLES", "advisory_warnings": []}
    if not leg_anchor_validation.get("valid"):
        return {"valid": False, "setup_state": "INVALID_LEG_ANCHORS", "reason": "LEG_ANCHOR_VALIDATION_FAILED", "no_leg_found": False, "timeframe_validation": relation, "htf_context": htf_context, "leg": leg, "secondary_leg": secondary_leg, "leg_reconciliation": leg_reconciliation, "leg_anchor_validation": leg_anchor_validation, "leg_qualification": {"qualifies": False, "status": "BLOCKED", "reason": "INVALID_LEG_ANCHORS", "contacts": []}, "custom_ob": None, "custom_ob_status": "BLOCKED_BY_INVALID_LEG_ANCHORS", "advisory_warnings": []}
    # Advisory gates: reported in `advisory_warnings` and in the chart's warning
    # badge.  They block the setup only when the caller explicitly asks for it.
    advisory_warnings: list[str] = []
    consensus_status = leg_reconciliation.get("status", "INVALID")
    if consensus_status != "CONFIRMED":
        advisory_warnings.append(
            "detector_consensus_conflict" if consensus_status == "CONFLICT" else "detector_consensus_not_confirmed")
    junction = find_junction_candle(df, leg["c1"]["index"], leg["c2"]["index"], c)
    custom_ob = detect_custom_order_block(df, junction, c, lookback=50)
    if custom_ob and custom_ob.get("associated_leg_indices"):
        left, right = [int(x) for x in custom_ob["associated_leg_indices"]]
        span_start = int(leg.get("start_index", leg["c1"]["index"]))
        span_end = int(leg.get("end_index", leg["c2"]["index"]))
        same_direction = 0 <= left < right < len(df) and _direction(df.iloc[left]) == leg["direction"] and _direction(df.iloc[right]) == leg["direction"] and validate_leg_connection(df.iloc[left], df.iloc[right], c["connection_epsilon"])
        custom_ob["matches_selected_leg"] = bool(span_start <= left < right <= span_end and same_direction)
    leg_qualification = qualify_leg_interaction(df, leg, custom_ob, c)
    if not leg_qualification.get("qualifies"):
        advisory_warnings.append("leg_did_not_touch_a_pre_existing_market_reference")
    custom_ob_status = ("FOUND" if custom_ob and custom_ob.get("matches_selected_leg")
                        else "FOUND_UNATTACHED_IN_LAST_50_LTF_CANDLES" if custom_ob
                        else "NOT_FOUND_IN_LAST_50_LTF_CANDLES")
    if c.get("leg_require_consensus") and consensus_status != "CONFIRMED":
        return {"valid": False, "setup_state": "INVALID_LEG_CONFLICT" if consensus_status == "CONFLICT" else "INVALID_LEG_CONSENSUS",
                "reason": "LEG_DETECTOR_CONFLICT" if consensus_status == "CONFLICT" else "LEG_CONSENSUS_NOT_CONFIRMED",
                "no_leg_found": False, "timeframe_validation": relation, "htf_context": htf_context, "leg": leg,
                "secondary_leg": secondary_leg, "leg_reconciliation": leg_reconciliation,
                "leg_anchor_validation": leg_anchor_validation, "leg_qualification": leg_qualification,
                "junction": junction, "custom_ob": custom_ob, "custom_ob_status": custom_ob_status,
                "advisory_warnings": advisory_warnings, "fibonacci": [], "entries": [], "orders": [], "filled_entries": []}
    if c.get("leg_require_interaction") and not leg_qualification.get("qualifies"):
        return {"valid": False, "setup_state": "UNQUALIFIED_LEG_INTERACTION", "reason": "LEG_DID_NOT_INTERACT_WITH_REQUIRED_REFERENCE",
                "no_leg_found": False, "timeframe_validation": relation, "htf_context": htf_context, "leg": leg,
                "secondary_leg": secondary_leg, "leg_reconciliation": leg_reconciliation,
                "leg_anchor_validation": leg_anchor_validation, "leg_qualification": leg_qualification,
                "junction": junction, "custom_ob": custom_ob, "custom_ob_status": custom_ob_status,
                "advisory_warnings": advisory_warnings, "fibonacci": [], "entries": [], "orders": [], "filled_entries": []}
    # An OB may be searched independently over the last 50 bars, but it only
    # modifies risk if its connected candle pair lies inside the chosen swing.
    risk_ob = custom_ob if custom_ob and custom_ob.get("matches_selected_leg") else None
    # Fibonacci is anchored to the selected LEG's own direction (HTF-aligned or
    # channel-aligned).  Using HTF here caused FIBONACCI_ANCHOR_ORDER_MISMATCH
    # whenever dual-direction scan picked a longer channel leg opposite to HTF.
    fib_direction = leg.get("direction") or htf_context.get("direction")
    fib = calculate_fibonacci(
        leg["leg_open"], leg["leg_close"], c["fib_levels"],
        direction=fib_direction,
    )
    for x in fib:
        x["direction"] = fib_direction
    fib = calculate_entry_risk(check_fib_ob_overlap(fib, risk_ob), c["base_risk"], c["ob_mult"])
    sl = calculate_stop_loss(leg["direction"], leg["leg_low"], leg["leg_high"])
    setup_id = build_setup_id(symbol, htf, ltf, leg["c1"]["timestamp"], leg["c2"]["timestamp"])
    entries = []
    for item in fib:
        ps = calculate_position_size(balance, item["risk_fraction"], item["price"], sl, value_per_point)
        entries.append({**item, "active": False, "position_size": ps.get("size"), "position_size_status": ps["status"]})
    orders = place_limit_orders(setup_id, entries, sl)
    total_risk = sum(x["risk_fraction"] for x in entries)
    fib_status = ("VALIDATED_BY_PRICE_FLOOR_TO_CEILING_LEG_AND_LEVEL_INTERACTION" if leg_qualification.get("qualifies")
                  else "VALIDATED_BY_PRICE_FLOOR_TO_CEILING_LEG_WITH_ADVISORY_WARNINGS")
    return {"valid": True, "setup_state": "VALIDATED", "timeframe_validation": relation, "htf_context": htf_context, "leg": leg, "secondary_leg": secondary_leg, "leg_reconciliation": leg_reconciliation, "leg_anchor_validation": leg_anchor_validation, "leg_qualification": leg_qualification, "advisory_warnings": advisory_warnings, "fibonacci_context": {"anchor_basis": "BODY_TO_BODY", "start_index": leg["start_index"], "end_index": leg["end_index"], "start_price": leg["leg_open"], "end_price": leg["leg_close"], "status": fib_status}, "junction": junction, "spinning_top": custom_ob, "custom_ob": custom_ob, "custom_ob_status": custom_ob_status, "fibonacci": fib, "entries": entries, "entry_risk_total": total_risk, "stop_loss": sl, "setup_id": setup_id, "orders": orders, "filled_entries": [], "lifecycle": ["DETECTED", "VALIDATED", "ORDERS_PLACED"], "position_size": {"status": "available" if all(x["position_size_status"] == "available" for x in entries) else "unavailable", "reason": None if balance is not None and value_per_point is not None else "value_per_point_not_provided"}}


def setup_to_dict(setup: dict[str, Any]) -> dict[str, Any]:
    return setup
