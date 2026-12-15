"""Canonical definition and detection of a price LEG.

Why this module exists
----------------------
``alirezastrategy`` and ``technicalview`` used to search a LEG inside a fixed
"last N candles" window and to reject a structurally valid LEG unless it touched
a pre-existing market reference.  That made the newest, most obvious LEG
invisible whenever its endpoint happened to sit outside the window, and it let an
older LEG replace the newest one.  This module re-defines the LEG from first
principles and removes both restrictions.

Definition of a LEG (citable)
-----------------------------
A **LEG** is the single directional price movement that runs from one confirmed
price extreme to the opposite confirmed price extreme:

* a **bullish LEG** runs from a confirmed **price floor** (swing low) to a
  confirmed **price ceiling** (swing high);
* a **bearish LEG** is the exact mirror: confirmed **price ceiling** → confirmed
  **price floor**.

* **Price ceiling** — a candle whose body top ``max(open, close)`` is strictly
  above the body top of the ``left`` candles before it and at or above the body
  top of the ``right`` candles after it.  This is the standard "fractal pivot"
  rule used by TradingView's ``ta.pivothigh(leftbars, rightbars)``.
* **Price floor** — the mirrored rule on the body bottom ``min(open, close)``
  (``ta.pivotlow``).
* The extreme is only *confirmed* once the ``right`` following candles have
  closed; the confirmation bar is recorded separately from the pivot bar so the
  detector never uses information that was not yet available.

Both anchors are read from candle **open/close** (the candle body), which is the
field pair the project fetches from the Binance Spot REST kline endpoint
(``GET /api/v3/klines``).  Wicks are recorded for display/audit but never anchor
a LEG, so a single wick spike cannot invent or move a LEG.

A movement only counts as a LEG **between a price floor and a price ceiling**
when it actually travels between them, i.e. the origin body price is the lowest
body price of the whole span and the endpoint body price is the highest body
price of the whole span (mirrored for bearish).  A swing-to-swing movement that
does not satisfy this is *just a leg-shaped move*, not a strategy LEG, and is
never accepted as the strategy basis.

Selection rules implemented here
--------------------------------
1. Price ceilings and price floors are detected **before** any LEG is searched.
2. There is **no candle-count limit**: every available closed candle is scanned.
3. A candidate is a LEG only if it really travelled between a floor and a
   ceiling (``travels_between_floor_and_ceiling``); leg-shaped moves that did
   not are never put in the selection pool.
4. Strategy pool = every valid (origin, endpoint) pair - pivot-confirmed or
   still running - whose start..end price range contains the latest closed
   price.  The NEWEST one (largest end index, then largest start index) wins.
   ``leg_selection_mode="longest_of_five_newest"`` restores the old rule.
5. Touching a pre-existing market reference is *advisory*: it is reported, but it
   never replaces the newest LEG with an older one.

References
----------
* TradingView, *Pine Script v6 reference — ``ta.pivothigh()`` / ``ta.pivotlow()``*
  https://www.tradingview.com/pine-script-reference/v6/#fun_ta.pivothigh
  (pivot confirmation with ``leftbars``/``rightbars``).
* TradingView, *Fibonacci retracement drawing tool* — a retracement is drawn
  between two user-selected points, the LEG origin and its endpoint.
  https://www.tradingview.com/support/solutions/43000518158-fibonacci-retracement-drawing-tool/
* Investopedia, *Swing High*, *Swing Low*, *Zig Zag Indicator* — a swing low is
  a trough lower than the bars around it, a swing high is a peak higher than the
  bars around it; a ZigZag chart is the sequence of straight legs between them.
  https://www.investopedia.com/terms/s/swinglow.asp
  https://www.investopedia.com/terms/z/zig_zag_indicator.asp
* Edwards & Magee, *Technical Analysis of Stock Trends* — trend definition from
  successive peaks and troughs.
* Lo, Mamaysky & Wang (2000), *Foundations of Technical Analysis*, NBER Working
  Paper 7613 — motivation for an algorithmic, repeatable pattern definition.
  https://www.nber.org/system/files/working_papers/w7613/w7613.pdf
* Binance Spot REST API, *Market data / Kline* — source of the open/close values
  used by the anchors.
  https://developers.binance.com/docs/binance-spot-api-docs/rest-api/market-data-endpoints
"""
from __future__ import annotations

from typing import Any, Iterable

import numpy as np
import pandas as pd

SELECTION_RULE_NEWEST = "NEWEST_FLOOR_TO_CEILING_LEG_CONTAINING_LATEST_CLOSED_PRICE"
SELECTION_RULE_LARGEST_IN_VIEWPORT = "LARGEST_FLOOR_TO_CEILING_LEG_IN_VIEWPORT_CONTAINING_LATEST_CLOSED_PRICE"
PRICE_CEILING = "PRICE_CEILING"
PRICE_FLOOR = "PRICE_FLOOR"

LEG_DEFINITION = (
    "LEG = single directional movement from a confirmed price floor to a "
    "confirmed price ceiling (bullish) or the mirror (bearish); both anchors "
    "are candle open/close body extremes confirmed by pivot_left/pivot_right "
    "closed candles."
)

DEFAULT_LEG_CONFIG: dict[str, Any] = {
    # Pivot confirmation window; this is part of the pivot definition, not a
    # candle-count limit on the LEG search.
    "leg_pivot_left": 2,
    "leg_pivot_right": 2,
    # Optional quality gates. Slightly relaxed so clear visual legs (e.g. ARBUSDT)
    # are not erased while still filtering pure noise.
    "leg_min_directionality_ratio": 0.50,
    "leg_min_atr_mult": 1.0,
    # ZigZag-style minimum movement gate.  1.5% is deliberately below the
    # commonly cited 5% starting point so normal 4h crypto legs are not erased.
    "leg_min_reversal_pct": 0.012,
    "leg_min_duration_bars": 3,
    "atr_period": 14,
    # Advisory only: touching a pre-existing reference is reported, never used to
    # replace the newest LEG with an older one.
    "leg_require_interaction": False,
    # Strategy selection among legs that travelled between a floor and a
    # ceiling AND contain the latest closed price:
    #   "newest"                 -> the most recent one (rule 4: largest end
    #                              index, then largest start index)
    #   "longest_of_five_newest" -> take five newest by start, pick longest
    #   "largest_in_viewport"    -> largest displacement among legs whose
    #                              origin lies inside the chart viewport
    #                              (chart_candles newest bars)
    "leg_selection_mode": "newest",
    # Viewport size used by largest_in_viewport selection (mirrors strategy chart).
    # Chart viewport: last N newest closed candles (default 70).
    "chart_candles": 70,
    # Also scan legs aligned with the LTF regression-channel direction (when it
    # differs from HTF).  Candidates from both directions that sit in the
    # viewport and contain current price compete; the longer displacement wins.
    "leg_also_scan_channel_direction": True,
    "leg_channel_direction_lookback": 40,
    # 1.0 = any price inside the leg's start..end range qualifies (this
    # includes the 61.8%-78.6% golden zone and a full retracement).
    "leg_max_active_retracement": 1.0,
    # False (default): a leg needs BOTH a confirmed floor and a confirmed
    # ceiling.  A still-running move whose extreme is not pivot-confirmed yet is
    # NOT a leg - the strategy simply reports NO LEG FOUND and stays flat.
    "leg_allow_unconfirmed_endpoint": False,
}


def leg_cfg(config: dict[str, Any] | None = None) -> dict[str, Any]:
    out = dict(DEFAULT_LEG_CONFIG)
    if config:
        out.update(config)
    return out


# ---------------------------------------------------------------------------
# input validation
# ---------------------------------------------------------------------------

def _prepare_frame(df: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, pd.Series, str | None]:
    """Return (open, high, low, close, timestamps, error)."""
    required = {"open_time", "open", "high", "low", "close"}
    if not required.issubset(df.columns):
        return (np.empty(0),) * 4 + (pd.Series(dtype="datetime64[ns, UTC]"), "missing_ohlc_or_timestamp_columns")
    try:
        times = pd.to_datetime(df["open_time"], utc=True, errors="coerce")
        ohlc = df[["open", "high", "low", "close"]].apply(pd.to_numeric, errors="coerce").to_numpy(float)
    except (TypeError, ValueError):
        return (np.empty(0),) * 4 + (pd.Series(dtype="datetime64[ns, UTC]"), "invalid_ohlc_or_timestamp_data")
    if times.isna().any():
        return (np.empty(0),) * 4 + (times, "invalid_candle_timestamp")
    if times.duplicated().any() or not times.is_monotonic_increasing:
        return (np.empty(0),) * 4 + (times, "non_monotonic_or_duplicate_candle_timestamps")
    if not np.isfinite(ohlc).all() or np.any(ohlc <= 0):
        return (np.empty(0),) * 4 + (times, "non_finite_or_non_positive_ohlc")
    if np.any(ohlc[:, 1] < np.maximum(ohlc[:, 0], ohlc[:, 3])) or np.any(ohlc[:, 2] > np.minimum(ohlc[:, 0], ohlc[:, 3])):
        return (np.empty(0),) * 4 + (times, "inconsistent_ohlc_range")
    return ohlc[:, 0], ohlc[:, 1], ohlc[:, 2], ohlc[:, 3], times, None


def body_highs(df: pd.DataFrame) -> pd.Series:
    """Body top of every candle: ``max(open, close)``."""
    return df[["open", "close"]].astype(float).max(axis=1)


def body_lows(df: pd.DataFrame) -> pd.Series:
    """Body bottom of every candle: ``min(open, close)``."""
    return df[["open", "close"]].astype(float).min(axis=1)


# ---------------------------------------------------------------------------
# step 1 — price ceilings and price floors
# ---------------------------------------------------------------------------

def confirmed_price_extremes(
    df: pd.DataFrame,
    left: int = 2,
    right: int = 2,
    price_basis: str = "body",
) -> dict[str, list[dict[str, Any]]]:
    """Detect every confirmed price ceiling (swing high) and floor (swing low).

    Equal-price plateaus pick their first bar: the left comparison is strict and
    the right comparison is inclusive.  The pivot bar and the bar at which the
    pivot became knowable are reported separately.
    """
    left, right = int(left), int(right)
    basis = str(price_basis).lower()
    if left < 1 or right < 1:
        raise ValueError("PIVOT_CONFIRMATION_WINDOW_MUST_BE_POSITIVE")
    if basis not in {"body", "wick"}:
        raise ValueError("PIVOT_PRICE_BASIS_MUST_BE_BODY_OR_WICK")
    o, h, l, c, times, error = _prepare_frame(df)
    if error:
        return {"ceilings": [], "floors": []}
    body_high = np.maximum(o, c)
    body_low = np.minimum(o, c)
    highs = h if basis == "wick" else body_high
    lows = l if basis == "wick" else body_low

    def timestamp_at(index: int) -> str | None:
        value = times.iloc[index]
        return value.isoformat() if pd.notna(value) else None

    result: dict[str, list[dict[str, Any]]] = {"ceilings": [], "floors": []}
    for index in range(left, len(df) - right):
        confirmation_index = index + right
        common = {
            "index": int(index),
            "timestamp": timestamp_at(index),
            "confirmed_at_index": int(confirmation_index),
            "confirmed_at_timestamp": timestamp_at(confirmation_index),
            "wick_high": float(h[index]),
            "wick_low": float(l[index]),
            "body_high": float(body_high[index]),
            "body_low": float(body_low[index]),
            "price_basis": basis.upper(),
        }
        if (highs[index] > np.max(highs[index - left:index]) and
                highs[index] >= np.max(highs[index + 1:index + right + 1])):
            result["ceilings"].append({**common, "kind": PRICE_CEILING, "label": "SWING HIGH",
                                       "price": float(highs[index])})
        if (lows[index] < np.min(lows[index - left:index]) and
                lows[index] <= np.min(lows[index + 1:index + right + 1])):
            result["floors"].append({**common, "kind": PRICE_FLOOR, "label": "SWING LOW",
                                     "price": float(lows[index])})
    return result


# ---------------------------------------------------------------------------
# step 2 — the LEG itself
# ---------------------------------------------------------------------------

def _atr(df: pd.DataFrame, period: int = 14) -> float:
    if df.empty:
        return 0.0
    close = df["close"].astype(float)
    tr = pd.concat([
        (df["high"] - df["low"]).abs(),
        (df["high"] - close.shift()).abs(),
        (df["low"] - close.shift()).abs(),
    ], axis=1).max(axis=1)
    value = tr.tail(int(period)).mean()
    return float(value) if pd.notna(value) else float(tr.mean() or 0.0)


def _directionality(closes: np.ndarray, start: int, end: int, bullish: bool) -> float:
    path = closes[start:end + 1]
    if len(path) < 2:
        return 0.0
    travel = float(np.abs(np.diff(path)).sum())
    net = float(path[-1] - path[0]) * (1.0 if bullish else -1.0)
    return net / travel if travel > 0 else 0.0


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= max(abs(a), abs(b), 1.0) * 1e-12


def estimate_ltf_channel_direction(
    df: pd.DataFrame,
    lookback: int = 40,
) -> str | None:
    """Estimate LTF movement-channel direction from a linear regression on closes.

    Returns ``"BULLISH"``, ``"BEARISH"``, or ``None`` when the slope is flat /
    data is insufficient.  Used as the second leg-scan scenario so that an
    obvious floor↔ceiling leg aligned with the local channel is not missed when
    HTF direction alone would point the other way.
    """
    if df is None or len(df) < 5:
        return None
    n = max(5, min(int(lookback), len(df)))
    closes = df["close"].astype(float).to_numpy()[-n:]
    if np.any(~np.isfinite(closes)):
        return None
    x = np.arange(n, dtype=float)
    try:
        slope = float(np.polyfit(x, closes, 1)[0])
    except Exception:
        return None
    # Require a meaningful slope relative to local volatility so pure noise
    # does not invent a channel direction.
    atr_proxy = float(np.mean(np.abs(np.diff(closes)))) if n > 1 else 0.0
    threshold = max(atr_proxy * 0.05, abs(float(closes[-1])) * 1e-6, 1e-12)
    if slope > threshold:
        return "BULLISH"
    if slope < -threshold:
        return "BEARISH"
    return None


def travels_between_floor_and_ceiling(
    body_low: np.ndarray,
    body_high: np.ndarray,
    start_index: int,
    end_index: int,
    bullish: bool,
) -> bool:
    """True when the span really runs from its floor to its ceiling.

    Bullish: the origin body price is the lowest body price of the span and the
    endpoint body price is the highest body price of the span.  Bearish mirrors.
    """
    if start_index < 0 or end_index <= start_index:
        return False
    span_low = float(np.min(body_low[start_index:end_index + 1]))
    span_high = float(np.max(body_high[start_index:end_index + 1]))
    if bullish:
        return _close(float(body_low[start_index]), span_low) and _close(float(body_high[end_index]), span_high)
    return _close(float(body_high[start_index]), span_high) and _close(float(body_low[end_index]), span_low)


def _leg_payload(
    df: pd.DataFrame,
    times: pd.Series,
    body_low: np.ndarray,
    body_high: np.ndarray,
    closes: np.ndarray,
    start: int,
    end: int,
    direction: str,
    pivot_left: int,
    pivot_right: int,
    start_pivot: dict[str, Any],
    end_pivot: dict[str, Any],
    atr_value: float,
    min_directionality: float,
    min_atr_mult: float,
    extremes: dict[str, list[dict[str, Any]]],
) -> dict[str, Any]:
    bullish = direction == "BULLISH"
    start_price = float(body_low[start]) if bullish else float(body_high[start])
    end_price = float(body_high[end]) if bullish else float(body_low[end])
    span_low = float(np.min(body_low[start:end + 1]))
    span_high = float(np.max(body_high[start:end + 1]))
    displacement = abs(end_price - start_price)
    size_atr = displacement / atr_value if atr_value > 0 else 0.0
    ratio = _directionality(closes, start, end, bullish)
    c1, c2 = df.iloc[start], df.iloc[end]
    return {
        "valid": True,
        "reason": "valid",
        "direction": direction,
        "leg_type": "PRICE_FLOOR_TO_PRICE_CEILING" if bullish else "PRICE_CEILING_TO_PRICE_FLOOR",
        "anchor_basis": "BODY_TO_BODY",
        "leg_definition": LEG_DEFINITION,
        "selection_priority": "NEWEST_CONFIRMED_ENDPOINT_THEN_NEWEST_CONFIRMED_PRICE_EXTREME_ORIGIN",
        "candle_count_limit_removed": True,
        "search_scope": "ALL_AVAILABLE_CLOSED_CANDLES",
        "moved_between_price_floor_and_ceiling": True,
        "leg_duration_bars": int(end - start + 1),
        "htf_aligned": True,
        "scan_lookback": int(len(df)),
        "requested_search_windows": [],
        "search_windows_tried": [],
        "start_index": int(start),
        "end_index": int(end),
        "start_confirmed_at_index": int(start_pivot["confirmed_at_index"]),
        "end_confirmed_at_index": int(end_pivot["confirmed_at_index"]),
        "start_confirmed_at_timestamp": start_pivot["confirmed_at_timestamp"],
        "end_confirmed_at_timestamp": end_pivot["confirmed_at_timestamp"],
        "start_label": "PRICE FLOOR (SWING LOW)" if bullish else "PRICE CEILING (SWING HIGH)",
        "end_label": "PRICE CEILING (SWING HIGH)" if bullish else "PRICE FLOOR (SWING LOW)",
        "start_kind": start_pivot["kind"],
        "end_kind": end_pivot["kind"],
        "start_price": start_price,
        "end_price": end_price,
        "leg_open": start_price,
        "leg_close": end_price,
        "leg_low": span_low,
        "leg_high": span_high,
        "leg_displacement": float(displacement),
        "atr_at_endpoint": float(atr_value),
        "atr_at_c2": float(atr_value),
        "leg_size_atr": float(size_atr),
        "min_atr_mult": float(min_atr_mult),
        "directionality_ratio": float(ratio),
        "min_directionality_ratio": float(min_directionality),
        "endpoint_confirmation": "BODY_PIVOT_CONFIRMED_BY_CLOSED_NEIGHBOURS",
        "pivot_left": int(pivot_left),
        "pivot_right": int(pivot_right),
        "pivot_lookback": int(len(df)),
        "price_ceiling_count": len(extremes.get("ceilings", [])),
        "price_floor_count": len(extremes.get("floors", [])),
        "c1": {
            "index": int(start),
            "timestamp": times.iloc[start].isoformat(),
            "confirmed_at_index": int(start_pivot["confirmed_at_index"]),
            "confirmed_at_timestamp": start_pivot["confirmed_at_timestamp"],
            "open": float(c1["open"]), "high": float(c1["high"]),
            "low": float(c1["low"]), "close": float(c1["close"]),
            "body_anchor": start_price,
        },
        "c2": {
            "index": int(end),
            "timestamp": times.iloc[end].isoformat(),
            "confirmed_at_index": int(end_pivot["confirmed_at_index"]),
            "confirmed_at_timestamp": end_pivot["confirmed_at_timestamp"],
            "open": float(c2["open"]), "high": float(c2["high"]),
            "low": float(c2["low"]), "close": float(c2["close"]),
            "body_anchor": end_price,
        },
    }


def _potential_leg(
    df: pd.DataFrame,
    times: pd.Series,
    body_low: np.ndarray,
    body_high: np.ndarray,
    direction: str,
    pivot_left: int,
    pivot_right: int,
    extremes: dict[str, list[dict[str, Any]]],
) -> dict[str, Any] | None:
    """Describe the newest not-yet-confirmed extreme, without making it a LEG."""
    bullish = direction == "BULLISH"
    levels = body_high if bullish else body_low
    for index in range(len(df) - 1, max(pivot_left, len(df) - pivot_right - 1) - 1, -1):
        if index < pivot_left:
            break
        left_window = levels[index - pivot_left:index]
        if len(left_window) < pivot_left:
            continue
        is_extreme = levels[index] > float(np.max(left_window)) if bullish else levels[index] < float(np.min(left_window))
        if not is_extreme:
            continue
        remaining = max(0, pivot_right - (len(df) - 1 - index))
        opposite = extremes["floors"] if bullish else extremes["ceilings"]
        sources = [item for item in opposite if int(item["index"]) < index]
        if not sources:
            return None
        source = max(sources, key=lambda item: int(item["index"]))
        return {
            "valid": False,
            "state": "POTENTIAL",
            "direction": direction,
            "leg_type": "PROVISIONAL_SWING_TO_SWING",
            "anchor_basis": "BODY_TO_BODY",
            "start_index": int(source["index"]),
            "end_index": int(index),
            "start_label": "PRICE FLOOR (SWING LOW)" if bullish else "PRICE CEILING (SWING HIGH)",
            "end_label": "POTENTIAL PRICE CEILING" if bullish else "POTENTIAL PRICE FLOOR",
            "start_price": float(source["price"]),
            "end_price": float(levels[index]),
            "confirmation_bars_remaining": int(remaining),
            "reason": "waiting_for_post_extreme_swing_confirmation",
        }
    return None



def _active_current_legs(
    df: pd.DataFrame, times: pd.Series, body_low: np.ndarray, body_high: np.ndarray,
    closes: np.ndarray, direction: str, sources: list[dict[str, Any]],
    pivot_left: int, pivot_right: int, atr_value: float, min_directionality: float,
    min_atr_mult: float, min_reversal_pct: float, min_duration_bars: int,
    min_directional_candle_ratio: float, extremes: dict[str, list[dict[str, Any]]],
    max_retracement: float = 1.0,
) -> list[dict[str, Any]]:
    """Return every ongoing floor-to-ceiling / ceiling-to-floor leg whose price
    range still contains the latest closed price.

    ``max_retracement`` is 1.0 (= the full start..end range) by default, so a
    price sitting inside the 61.8%-78.6% golden zone no longer disqualifies
    the leg.  Selection among the returned candidates is done by the caller.

    The anchor endpoint is the intraleg body extreme, not an arbitrary current
    close.  The latest closed candle must still lie after the origin and inside
    that active price range; therefore an old completed leg cannot qualify just
    because it once had a similar price range.
    """
    if not sources or len(df) < pivot_left + 2:
        return []
    bullish = direction == "BULLISH"
    current_index = len(df) - 1
    current_price = float(closes[current_index])
    levels = body_high if bullish else body_low
    opens = df["open"].astype(float).to_numpy()
    active_min_directionality = max(0.35, min_directionality * 0.70)
    candidates: list[dict[str, Any]] = []
    for source in sorted(sources, key=lambda item: int(item["index"]), reverse=True):
        start = int(source["index"])
        if start >= current_index:
            continue
        tail = levels[start + 1:current_index + 1]
        offset = int(np.argmax(tail) if bullish else np.argmin(tail))
        end = start + 1 + offset
        if end <= start:
            continue
        start_price = float(body_low[start]) if bullish else float(body_high[start])
        end_price = float(body_high[end]) if bullish else float(body_low[end])
        lo, hi = sorted((start_price, end_price))
        if not (lo <= current_price <= hi):
            continue
        displacement = abs(end_price - start_price)
        if displacement <= 0:
            continue
        retracement = abs(current_price - end_price) / displacement
        if retracement > float(max_retracement):
            continue
        if not travels_between_floor_and_ceiling(body_low, body_high, start, end, bullish):
            continue
        duration = end - start + 1
        reversal_pct = displacement / max(abs(start_price), 1e-12)
        size_atr = displacement / atr_value if atr_value > 0 else 0.0
        ratio = _directionality(closes, start, end, bullish)
        if duration < min_duration_bars or reversal_pct < min_reversal_pct or (min_atr_mult > 0 and size_atr < min_atr_mult):
            continue
        if ratio <= 0 or ratio < active_min_directionality:
            continue
        deltas = closes[start:end + 1] - opens[start:end + 1]
        directional = int(np.sum(deltas > 0 if bullish else deltas < 0))
        non_doji = int(np.sum(np.abs(deltas) > max(1e-12, atr_value * 0.02)))
        directional_ratio = directional / non_doji if non_doji else 0.0
        if directional_ratio < min_directional_candle_ratio:
            continue
        endpoint = {"index": end, "kind": PRICE_CEILING if bullish else PRICE_FLOOR,
                    "confirmed_at_index": current_index,
                    "confirmed_at_timestamp": times.iloc[current_index].isoformat(),
                    "timestamp": times.iloc[end].isoformat()}
        leg = _leg_payload(df, times, body_low, body_high, closes, start, end, direction,
                           pivot_left, pivot_right, source, endpoint, atr_value,
                           min_directionality, min_atr_mult, extremes)
        leg.update({"active_current_leg": True, "current_index": current_index,
                    "current_price": current_price, "current_price_inside_leg": True,
                    "current_candle_in_leg": True, "active_leg_through_current_index": True,
                    "current_retracement_ratio": float(retracement),
                    "active_directionality_floor": float(active_min_directionality),
                    "endpoint_confirmation": "ACTIVE_LEG_CURRENT_CLOSED_CANDLE_INSIDE_RANGE",
                    "origin_selection": "UP_TO_FIVE_NEWEST_CONFIRMED_ORIGINS",
                    "origin_is_range_extreme": False, "source_pivot_required": True,
                    "reversal_pct": float(reversal_pct), "min_reversal_pct": float(min_reversal_pct),
                    "directional_candle_ratio": float(directional_ratio),
                    "min_directional_candle_ratio": float(min_directional_candle_ratio),
                    "min_duration_bars": int(min_duration_bars)})
        candidates.append(leg)
    return candidates



def _scan_legs_for_direction(
    df: pd.DataFrame,
    direction: str,
    *,
    extremes: dict[str, list],
    body_low: np.ndarray,
    body_high: np.ndarray,
    closes: np.ndarray,
    o: np.ndarray,
    times: pd.Series,
    atr_value: float,
    pivot_left: int,
    pivot_right: int,
    min_directionality: float,
    min_atr_mult: float,
    min_reversal_pct: float,
    min_duration_bars: int,
    min_directional_candle_ratio: float,
    newest_first: bool,
    max_legs: int | None,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """Scan confirmed floor↔ceiling legs in a single direction."""
    bullish = direction == "BULLISH"
    endpoint_key = "ceilings" if bullish else "floors"
    source_key = "floors" if bullish else "ceilings"
    endpoints = sorted(extremes[endpoint_key], key=lambda item: int(item["index"]), reverse=True)
    sources = sorted(extremes[source_key], key=lambda item: int(item["index"]), reverse=True)

    legs: list[dict[str, Any]] = []
    checked_endpoints = 0
    rejected_not_between_extremes = 0
    rejected_directionality = 0
    rejected_small = 0
    range_origin_candidates = 0

    for endpoint in endpoints:
        end = int(endpoint["index"])
        if end >= len(df):
            continue
        checked_endpoints += 1
        candidates = [item for item in sources if int(item["index"]) < end and int(item["index"]) >= pivot_left]
        found_for_endpoint: dict[str, Any] | None = None
        extra_for_endpoint: list[dict[str, Any]] = []
        for source in candidates:
            start_index = int(source["index"])
            range_origin_candidates += 1
            if not travels_between_floor_and_ceiling(body_low, body_high, start_index, end, bullish):
                rejected_not_between_extremes += 1
                continue
            duration_bars = end - start_index + 1
            start_price = float(body_low[start_index]) if bullish else float(body_high[start_index])
            end_price = float(body_high[end]) if bullish else float(body_low[end])
            displacement = abs(end_price - start_price)
            reversal_pct = displacement / max(abs(start_price), 1e-12)
            size_atr = displacement / atr_value if atr_value > 0 else 0.0
            if duration_bars < min_duration_bars or reversal_pct < min_reversal_pct or (min_atr_mult > 0 and size_atr < min_atr_mult):
                rejected_small += 1
                continue
            ratio = _directionality(closes, start_index, end, bullish)
            # Strictly predominant: a path with exactly half backtracking is
            # choppy, not directional.
            if ratio <= 0 or ratio <= min_directionality:
                rejected_directionality += 1
                continue
            body_deltas = closes[start_index:end + 1] - o[start_index:end + 1]
            directional_count = int(np.sum(body_deltas > 0 if bullish else body_deltas < 0))
            non_doji_count = int(np.sum(np.abs(body_deltas) > max(1e-12, atr_value * 0.02)))
            directional_ratio = directional_count / non_doji_count if non_doji_count else 0.0
            if directional_ratio < min_directional_candle_ratio:
                rejected_directionality += 1
                continue
            found_for_endpoint = _leg_payload(
                df, times, body_low, body_high, closes, start_index, end, direction,
                pivot_left, pivot_right, source, endpoint, atr_value,
                min_directionality, min_atr_mult, extremes,
            )
            found_for_endpoint["origin_selection"] = "NEWEST_CONFIRMED_PRICE_FLOOR_OR_CEILING"
            found_for_endpoint["origin_is_range_extreme"] = False
            found_for_endpoint["source_pivot_required"] = True
            found_for_endpoint["reversal_pct"] = float(reversal_pct)
            found_for_endpoint["min_reversal_pct"] = float(min_reversal_pct)
            found_for_endpoint["directional_candle_ratio"] = float(directional_ratio)
            found_for_endpoint["min_directional_candle_ratio"] = float(min_directional_candle_ratio)
            found_for_endpoint["min_duration_bars"] = int(min_duration_bars)
            found_for_endpoint["scan_direction"] = direction
            if newest_first:
                # Keep EVERY valid floor->ceiling origin of this endpoint so
                # larger (older origin) legs remain available for selection.
                extra_for_endpoint.append(found_for_endpoint)
                found_for_endpoint = None
                continue
            break
        if newest_first and extra_for_endpoint:
            legs.extend(extra_for_endpoint)
        if found_for_endpoint is not None:
            legs.append(found_for_endpoint)
            if max_legs is not None and not newest_first and len(legs) >= int(max_legs):
                break

    counters = {
        "checked_endpoints": int(checked_endpoints),
        "rejected_not_between_extremes": int(rejected_not_between_extremes),
        "rejected_directionality": int(rejected_directionality),
        "rejected_small": int(rejected_small),
        "range_origin_candidates": int(range_origin_candidates),
    }
    return legs, counters


def detect_legs(
    df: pd.DataFrame,
    htf_direction: str,
    config: dict[str, Any] | None = None,
    *,
    newest_first: bool = True,
    max_legs: int | None = None,
) -> dict[str, Any]:
    """Detect LEG(s) between a confirmed price floor and a confirmed price ceiling.

    ``newest_first=True`` (the AlirezaStrategy contract) returns the first LEG
    found while walking from the newest candle backwards and stops there.
    ``newest_first=False`` keeps scanning older endpoints and returns every LEG,
    which is what TechnicalView draws.
    """
    c = leg_cfg(config)
    if len(df) < 3:
        return {"valid": False, "reason": "insufficient_ltf_candles", "legs": [],
                "requested_search_windows": [], "search_windows_tried": [], "scan_lookback": int(len(df))}
    o, h, l, closes, times, error = _prepare_frame(df)
    if error:
        return {"valid": False, "reason": error, "legs": [], "requested_search_windows": [],
                "search_windows_tried": [], "scan_lookback": int(len(df))}

    pivot_left = max(1, int(c["leg_pivot_left"]))
    pivot_right = max(1, int(c["leg_pivot_right"]))
    min_directionality = max(0.0, float(c["leg_min_directionality_ratio"]))
    min_atr_mult = max(0.0, float(c["leg_min_atr_mult"]))
    min_reversal_pct = max(0.0, float(c.get("leg_min_reversal_pct", 0.0)))
    min_duration_bars = max(2, int(c.get("leg_min_duration_bars", 2)))
    min_directional_candle_ratio = max(0.0, min(1.0, float(c.get("leg_min_directional_candle_ratio", 0.0))))

    price_basis = str(c.get("leg_price_basis", "body")).lower()
    if price_basis not in {"body", "wick"}:
        price_basis = "body"
    extremes = confirmed_price_extremes(df, pivot_left, pivot_right, price_basis)
    if price_basis == "wick":
        body_high = h
        body_low = l
    else:
        body_high = np.maximum(o, closes)
        body_low = np.minimum(o, closes)
    atr_value = _atr(df, int(c.get("atr_period", 14)))


    # Resolve search directions:
    #   * HTF BULLISH/BEARISH  -> primary = HTF; also scan channel if different
    #   * HTF RANGE/UNAVAILABLE -> primary = LTF channel direction; also scan
    #     the opposite direction so a clear visual leg is never skipped just
    #     because the higher timeframe is ranging (ARBUSDT-style cases).
    ch_lookback = max(10, int(c.get("leg_channel_direction_lookback", 40)))
    channel_direction = estimate_ltf_channel_direction(df, ch_lookback)
    htf_ok = htf_direction in {"BULLISH", "BEARISH"}
    if newest_first and not htf_ok:
        # Strategy contract: the strategy basis is always traded WITH the HTF
        # direction, so without an HTF direction there is no strategy LEG.
        # (The TechnicalView context path below keeps scanning both sides and
        # is unaffected by this gate.)
        return {"valid": False, "reason": "htf_direction_unavailable", "status_label": "NO LEG FOUND",
                "legs": [], "requested_search_windows": [], "search_windows_tried": [],
                "scan_lookback": int(len(df)), "pivot_left": pivot_left, "pivot_right": pivot_right,
                "pivot_lookback": int(len(df)), "min_reversal_pct": min_reversal_pct,
                "min_atr_mult": min_atr_mult, "min_directionality_ratio": min_directionality,
                "channel_direction": channel_direction}
    scan_directions: list[str] = []
    if htf_ok:
        scan_directions.append(htf_direction)
        if (newest_first and bool(c.get("leg_also_scan_channel_direction", True))
                and channel_direction and channel_direction != htf_direction):
            scan_directions.append(channel_direction)
    else:
        # HTF ranging / unavailable: fall back to channel, then both sides.
        if channel_direction in {"BULLISH", "BEARISH"}:
            scan_directions.append(channel_direction)
            opposite = "BEARISH" if channel_direction == "BULLISH" else "BULLISH"
            if newest_first and bool(c.get("leg_also_scan_channel_direction", True)):
                scan_directions.append(opposite)
        else:
            scan_directions.extend(["BULLISH", "BEARISH"])

    if not scan_directions:
        return {"valid": False, "reason": "htf_direction_unavailable", "status_label": "NO LEG FOUND",
                "legs": [], "requested_search_windows": [], "search_windows_tried": [],
                "scan_lookback": int(len(df)), "pivot_left": pivot_left, "pivot_right": pivot_right,
                "pivot_lookback": int(len(df)), "min_reversal_pct": min_reversal_pct,
                "min_atr_mult": min_atr_mult, "min_directionality_ratio": min_directionality,
                "channel_direction": channel_direction}

    legs: list[dict[str, Any]] = []
    checked_endpoints = 0
    rejected_not_between_extremes = 0
    rejected_directionality = 0
    rejected_small = 0
    range_origin_candidates = 0
    primary_direction = scan_directions[0]

    for direction in scan_directions:
        dir_legs, counters = _scan_legs_for_direction(
            df, direction,
            extremes=extremes, body_low=body_low, body_high=body_high, closes=closes, o=o,
            times=times, atr_value=atr_value, pivot_left=pivot_left, pivot_right=pivot_right,
            min_directionality=min_directionality, min_atr_mult=min_atr_mult,
            min_reversal_pct=min_reversal_pct, min_duration_bars=min_duration_bars,
            min_directional_candle_ratio=min_directional_candle_ratio,
            newest_first=newest_first if direction == primary_direction else True,
            max_legs=max_legs if direction == primary_direction else None,
        )
        for item in dir_legs:
            item["scan_direction"] = direction
            item["channel_aligned"] = bool(channel_direction and direction == channel_direction)
            item["htf_aligned"] = bool(htf_ok and direction == htf_direction)
        legs.extend(dir_legs)
        checked_endpoints += counters["checked_endpoints"]
        rejected_not_between_extremes += counters["rejected_not_between_extremes"]
        rejected_directionality += counters["rejected_directionality"]
        rejected_small += counters["rejected_small"]
        range_origin_candidates += counters["range_origin_candidates"]

    sources = sorted(
        extremes["floors" if primary_direction == "BULLISH" else "ceilings"],
        key=lambda item: int(item["index"]), reverse=True,
    )
    # Keep a usable direction for active-leg helper even when HTF is RANGE.
    active_direction = primary_direction

    selection_mode = str(c.get("leg_selection_mode", "newest")).lower()
    active_candidates_all = _active_current_legs(
        df, times, body_low, body_high, closes, active_direction, sources,
        pivot_left, pivot_right, atr_value, min_directionality, min_atr_mult,
        min_reversal_pct, min_duration_bars, min_directional_candle_ratio, extremes,
        float(c.get("leg_max_active_retracement", 1.0)),
    )
    if not newest_first and active_candidates_all:
        # TechnicalView keeps its historical behaviour: one active leg.
        pool = sorted(active_candidates_all, key=lambda i: int(i["start_index"]), reverse=True)[:5]
        legs.append(max(pool, key=lambda i: (float(i.get("leg_displacement", 0.0)), int(i.get("leg_duration_bars", 0)))))

    counters = {
        "checked_endpoints": int(checked_endpoints),
        "confirmed_endpoint_candidates": int(checked_endpoints),
        "rejected_unconfirmed_endpoint_candidates": 0,
        "rejected_no_source_pivot_candidates": 0,
        "rejected_not_between_floor_and_ceiling": int(rejected_not_between_extremes),
        "rejected_directionality_candidates": int(rejected_directionality),
        "rejected_small_candidates": int(rejected_small),
        "price_ceiling_count": len(extremes["ceilings"]),
        "price_floor_count": len(extremes["floors"]),
        "confirmed_origin_candidates_checked": int(range_origin_candidates),
        "origin_source_pivot_required": True,
    }

    if legs and not newest_first:
        # TechnicalView is a context view: retain every qualified historical
        # LEG, plus the active current LEG when one exists.  Only the strategy
        # path applies the five-newest/longest/current-price selection rule.
        return {"valid": True, "legs": legs, "candidate_legs": legs, **counters,
                "potential_leg": None, "requested_search_windows": [],
                "search_windows_tried": [], "scan_lookback": int(len(df)),
                "pivot_left": pivot_left, "pivot_right": pivot_right,
                "pivot_lookback": int(len(df)), "min_reversal_pct": min_reversal_pct,
                "min_duration_bars": min_duration_bars, "min_atr_mult": min_atr_mult,
                "min_directionality_ratio": min_directionality,
                "selection_pool_rule": "TECHNICALVIEW_ALL_QUALIFIED_LEGS",
                "price_extremes": extremes}

    # ------------------------------------------------------------------
    # Strategy selection (AlirezaStrategy rule 3 + 4)
    #   * every candidate has ALREADY been proven to travel between a price
    #     floor and a price ceiling (travels_between_floor_and_ceiling);
    #     leg-shaped moves that did not are never in this pool;
    #   * both completed (pivot-confirmed) legs and still-running legs are
    #     eligible;
    #   * the latest closed price must lie inside the leg's start..end range;
    #   * the NEWEST such leg is the strategy basis.
    # ------------------------------------------------------------------
    current_price = float(closes[-1])
    pool: dict[tuple[int, int], dict[str, Any]] = {}
    if bool(c.get("leg_allow_unconfirmed_endpoint", False)):
        for item in active_candidates_all:
            pool[(int(item["start_index"]), int(item["end_index"]))] = item
    for item in legs:                       # confirmed legs win a duplicate key
        pool[(int(item["start_index"]), int(item["end_index"]))] = item
    containing = []
    for item in pool.values():
        # Strategy basis is always traded WITH the HTF direction, so only
        # HTF-aligned legs can be selected (channel-scan legs from the
        # opposite direction stay available for audit, never as the basis).
        if item.get("direction") != htf_direction:
            continue
        lo = min(float(item["start_price"]), float(item["end_price"]))
        hi = max(float(item["start_price"]), float(item["end_price"]))
        if lo <= current_price <= hi:
            item["current_price"] = current_price
            item["current_price_inside_leg"] = True
            containing.append(item)
    if containing:
        viewport = max(15, int(c.get("chart_candles", 70)))
        display_start = max(0, len(df) - viewport)
        # Prefer legs whose origin is inside the visible chart window so the
        # selected basis stays fresh (not expired / far older than the viewport).
        in_viewport = [item for item in containing if int(item["start_index"]) >= display_start]
        pool_for_select = in_viewport if in_viewport else containing

        if selection_mode == "longest_of_five_newest":
            newest_five = sorted(pool_for_select, key=lambda i: int(i["start_index"]), reverse=True)[:5]
            selected = max(newest_five, key=lambda i: (float(i.get("leg_displacement", 0.0)), int(i.get("leg_duration_bars", 0))))
            rule = "FIVE_NEWEST_LEGS_CONTAINING_LATEST_CLOSED_PRICE_THEN_LONGEST_DISPLACEMENT"
            candidates_for_report = newest_five
        elif selection_mode in {"largest_in_viewport", "largest", "longest"}:
            # Largest displacement (then duration, then newest end) among
            # floor↔ceiling legs that contain current price and (preferably)
            # have their origin inside the display candles range.
            candidates_for_report = sorted(
                pool_for_select,
                key=lambda i: (float(i.get("leg_displacement", 0.0)), int(i.get("leg_duration_bars", 0)), int(i.get("end_index", 0))),
                reverse=True,
            )
            selected = candidates_for_report[0]
            rule = SELECTION_RULE_LARGEST_IN_VIEWPORT
        else:
            # "newest" (legacy)
            candidates_for_report = sorted(
                pool_for_select,
                key=lambda i: (int(i["end_index"]), int(i["start_index"])),
                reverse=True,
            )
            selected = candidates_for_report[0]
            rule = SELECTION_RULE_NEWEST
        selected["selection_pool_size"] = len(containing)
        selected["selection_viewport_pool_size"] = len(pool_for_select)
        selected["selection_pool_rule"] = rule
        selected["selection_priority"] = rule
        selected["current_price_inside_leg"] = True
        selected["viewport_start_index"] = int(display_start)
        selected["chart_candles_used"] = int(viewport)
        potential = _potential_leg(df, times, body_low, body_high, active_direction,
                                   pivot_left, pivot_right, extremes)
        if potential and int(potential["end_index"]) <= int(selected["end_index"]):
            potential = None
        return {"valid": True, "legs": [selected], "candidate_legs": candidates_for_report[:5], **counters,
                "potential_leg": potential,
                "requested_search_windows": [], "search_windows_tried": [],
                "scan_lookback": int(len(df)),
                "pivot_left": pivot_left, "pivot_right": pivot_right,
                "pivot_lookback": int(len(df)),
                "min_reversal_pct": min_reversal_pct,
                "min_duration_bars": min_duration_bars,
                "min_atr_mult": min_atr_mult, "min_directionality_ratio": min_directionality,
                "selection_pool_rule": rule, "price_extremes": extremes,
                "confirmed_origin_candidates_checked": int(range_origin_candidates),
                "origin_source_pivot_required": True}
    if pool:
        return {"valid": False, "legs": [], "candidate_legs": [], **counters,
                "reason": "no_leg_between_floor_and_ceiling_contains_latest_closed_price",
                "status_label": "NO ACTIVE LEG FOUND",
                "potential_leg": _potential_leg(df, times, body_low, body_high, active_direction, pivot_left, pivot_right, extremes),
                "requested_search_windows": [], "search_windows_tried": [],
                "scan_lookback": int(len(df)), "pivot_left": pivot_left, "pivot_right": pivot_right,
                "pivot_lookback": int(len(df)), "min_reversal_pct": min_reversal_pct,
                "min_duration_bars": min_duration_bars, "min_atr_mult": min_atr_mult,
                "min_directionality_ratio": min_directionality, "price_extremes": extremes}

    potential = _potential_leg(df, times, body_low, body_high, active_direction,
                               pivot_left, pivot_right, extremes)
    reason = ("leg_below_minimum_atr_displacement" if rejected_small else
              "leg_not_predominantly_directional" if rejected_directionality else
              "no_move_between_a_price_floor_and_a_price_ceiling" if rejected_not_between_extremes else
              "waiting_for_post_extreme_swing_confirmation" if potential else
              "no_confirmed_price_extremes_in_available_candles")
    return {"valid": False, "legs": [], "reason": reason,
            "status_label": "POTENTIAL LEG — WAITING FOR SWING CONFIRMATION" if potential else "NO LEG FOUND",
            "potential_leg": potential, **counters,
            "requested_search_windows": [], "search_windows_tried": [],
            "scan_lookback": int(len(df)),
            "pivot_left": pivot_left, "pivot_right": pivot_right,
            "pivot_lookback": int(len(df)),
            "min_atr_mult": min_atr_mult, "min_directionality_ratio": min_directionality,
            "price_extremes": extremes}


def detect_latest_leg(df: pd.DataFrame, htf_direction: str,
                      config: dict[str, Any] | None = None) -> dict[str, Any]:
    """Return only the newest LEG that moved between a price floor and ceiling."""
    result = detect_legs(df, htf_direction, config, newest_first=True)
    if result.get("valid") and result.get("legs"):
        leg = dict(result["legs"][0])
        for key, value in result.items():
            if key in {"legs", "valid"}:
                continue
            leg.setdefault(key, value)
        leg["valid"] = True
        return leg
    out = {k: v for k, v in result.items() if k != "legs"}
    out["valid"] = False
    return out
