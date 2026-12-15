"""Shared geometry, swing detection and normalisation utilities for CandlePattern.

All distance / tolerance calculations prefer ATR-based or percentage-based
measures so algorithms remain stable across price scales and volatility regimes.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
import pandas as pd


def true_range(df: pd.DataFrame) -> pd.Series:
    high = df["high"].astype(float)
    low = df["low"].astype(float)
    prev_close = df["close"].astype(float).shift(1)
    tr = pd.concat(
        [(high - low).abs(), (high - prev_close).abs(), (low - prev_close).abs()],
        axis=1,
    ).max(axis=1)
    return tr


def atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    return true_range(df).rolling(period, min_periods=1).mean()


def atr_at(df: pd.DataFrame, idx: int, period: int = 14) -> float:
    series = atr(df, period)
    if idx < 0 or idx >= len(series):
        return float(series.iloc[-1]) if len(series) else 1e-9
    v = float(series.iloc[idx])
    return v if np.isfinite(v) and v > 0 else 1e-9


def confirmed_swings(
    df: pd.DataFrame,
    left: int = 2,
    right: int = 2,
) -> Tuple[List[int], List[int]]:
    """Return indices of confirmed swing highs and swing lows.

    A swing is only confirmed after `right` bars have closed to its right.
    Formation time == index; confirmation time == index + right.
    """
    n = len(df)
    if n < left + right + 1:
        return [], []
    hi = df["high"].to_numpy(float)
    lo = df["low"].to_numpy(float)
    highs: List[int] = []
    lows: List[int] = []
    for i in range(left, n - right):
        left_hi = hi[i - left : i]
        right_hi = hi[i + 1 : i + right + 1]
        if hi[i] >= left_hi.max() and hi[i] >= right_hi.max():
            highs.append(i)
        left_lo = lo[i - left : i]
        right_lo = lo[i + 1 : i + right + 1]
        if lo[i] <= left_lo.min() and lo[i] <= right_lo.min():
            lows.append(i)
    return highs, lows


def swing_points_with_meta(
    df: pd.DataFrame,
    left: int = 2,
    right: int = 2,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    highs_idx, lows_idx = confirmed_swings(df, left, right)
    n = len(df)
    highs = [
        {
            "index": i,
            "price": float(df["high"].iloc[i]),
            "confirmed_at": min(i + right, n - 1),
            "kind": "high",
        }
        for i in highs_idx
    ]
    lows = [
        {
            "index": i,
            "price": float(df["low"].iloc[i]),
            "confirmed_at": min(i + right, n - 1),
            "kind": "low",
        }
        for i in lows_idx
    ]
    return highs, lows


def trend_at(df: pd.DataFrame, end: int, lookback: int = 8) -> str:
    start = max(0, end - lookback + 1)
    if end - start < 3:
        return "unknown"
    y = df["close"].iloc[start : end + 1].to_numpy(float)
    if len(y) < 3 or not np.isfinite(y).all():
        return "unknown"
    slope = float(np.polyfit(np.arange(len(y)), y, 1)[0])
    scale = max(float(np.mean(np.abs(y))), 1e-12)
    rel = slope / scale
    if rel > 0.00015:
        return "up"
    if rel < -0.00015:
        return "down"
    return "sideways"


def line_fit(
    indices: Sequence[float],
    values: Sequence[float],
) -> Optional[Dict[str, float]]:
    if len(indices) < 2:
        return None
    x = np.asarray(indices, dtype=float)
    y = np.asarray(values, dtype=float)
    if not np.isfinite(x).all() or not np.isfinite(y).all():
        return None
    slope, intercept = np.polyfit(x, y, 1)
    fitted = slope * x + intercept
    residual = float(np.sqrt(np.mean((y - fitted) ** 2)))
    return {
        "slope": float(slope),
        "intercept": float(intercept),
        "rmse": residual,
        "x1": float(x[0]),
        "x2": float(x[-1]),
        "y1": float(slope * x[0] + intercept),
        "y2": float(slope * x[-1] + intercept),
        "n_points": len(x),
    }


def line_value(line: Dict[str, float], x: float) -> float:
    return float(line["slope"] * x + line["intercept"])


def line_quality(line: Optional[Dict[str, float]], atr_val: float) -> float:
    if line is None or atr_val <= 0:
        return 0.0
    rmse = line.get("rmse", 1e9)
    return float(np.clip(1.0 - rmse / (atr_val * 1.5 + 1e-12), 0.0, 1.0))


def count_touches(
    df: pd.DataFrame,
    line: Dict[str, float],
    indices: Sequence[int],
    side: str = "high",
    tol_atr: float = 0.4,
    atr_series: Optional[pd.Series] = None,
) -> int:
    if atr_series is None:
        atr_series = atr(df)
    count = 0
    for i in indices:
        price = float(df[side].iloc[i])
        expected = line_value(line, i)
        tol = max(float(atr_series.iloc[i]) * tol_atr, abs(expected) * 0.002)
        if abs(price - expected) <= tol:
            count += 1
    return count


def near_equal(a: float, b: float, atr_val: float, atr_mult: float = 0.35, pct: float = 0.008) -> bool:
    tol = max(atr_val * atr_mult, abs(a) * pct, abs(b) * pct, 1e-12)
    return abs(a - b) <= tol


def pct_diff(a: float, b: float) -> float:
    denom = max(abs(a), abs(b), 1e-12)
    return abs(a - b) / denom


def body_ratio(o: float, h: float, l: float, c: float) -> float:
    rng = max(h - l, 1e-12)
    return abs(c - o) / rng


def candle_metrics(df: pd.DataFrame, i: int) -> Dict[str, float]:
    o = float(df["open"].iloc[i])
    h = float(df["high"].iloc[i])
    l = float(df["low"].iloc[i])
    c = float(df["close"].iloc[i])
    rng = max(h - l, 1e-12)
    body = abs(c - o)
    return {
        "open": o,
        "high": h,
        "low": l,
        "close": c,
        "range": rng,
        "body": body,
        "body_ratio": body / rng,
        "upper_wick": h - max(o, c),
        "lower_wick": min(o, c) - l,
        "upper_wick_ratio": (h - max(o, c)) / rng,
        "lower_wick_ratio": (min(o, c) - l) / rng,
        "is_bull": c > o,
        "is_bear": c < o,
    }


def quadratic_fit(indices: Sequence[float], values: Sequence[float]) -> Optional[Dict[str, float]]:
    if len(indices) < 3:
        return None
    x = np.asarray(indices, dtype=float)
    y = np.asarray(values, dtype=float)
    if not np.isfinite(x).all() or not np.isfinite(y).all():
        return None
    try:
        coeffs = np.polyfit(x, y, 2)
    except Exception:
        return None
    fitted = np.polyval(coeffs, x)
    residual = float(np.sqrt(np.mean((y - fitted) ** 2)))
    return {
        "a": float(coeffs[0]),
        "b": float(coeffs[1]),
        "c": float(coeffs[2]),
        "rmse": residual,
        "vertex_x": float(-coeffs[1] / (2 * coeffs[0])) if abs(coeffs[0]) > 1e-15 else float(np.mean(x)),
    }


def is_u_shape(fit: Optional[Dict[str, float]], atr_val: float) -> bool:
    if fit is None:
        return False
    if fit["a"] <= 0:
        return False
    return fit["rmse"] < atr_val * 2.5


def is_inverted_u(fit: Optional[Dict[str, float]], atr_val: float) -> bool:
    if fit is None:
        return False
    if fit["a"] >= 0:
        return False
    return fit["rmse"] < atr_val * 2.5
