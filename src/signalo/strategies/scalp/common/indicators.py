
"""Lightweight OHLCV indicators for scalp strategies. No look-ahead."""
from __future__ import annotations
import numpy as np
import pandas as pd

def atr(df: pd.DataFrame, period: int = 14) -> pd.Series:
    high = df["high"].astype(float)
    low = df["low"].astype(float)
    close = df["close"].astype(float)
    prev_close = close.shift(1)
    tr = pd.concat([(high - low).abs(), (high - prev_close).abs(), (low - prev_close).abs()], axis=1).max(axis=1)
    return tr.rolling(period, min_periods=1).mean()

def roc(series: pd.Series, period: int = 5) -> pd.Series:
    return series.pct_change(period) * 100.0

def typical_price(df: pd.DataFrame) -> pd.Series:
    return (df["high"].astype(float) + df["low"].astype(float) + df["close"].astype(float)) / 3.0

def vwap_session(df: pd.DataFrame, reset_utc_hour: int = 0) -> pd.Series:
    if df.empty:
        return pd.Series(dtype=float)
    tp = typical_price(df)
    vol = df["volume"].astype(float).fillna(0.0)
    times = pd.to_datetime(df["open_time"], utc=True)
    session = (times - pd.Timedelta(hours=reset_utc_hour)).dt.floor("D")
    cum_pv = (tp * vol).groupby(session).cumsum()
    cum_v = vol.groupby(session).cumsum()
    out = cum_pv / cum_v.replace(0, np.nan)
    return out.ffill()

def swing_highs_lows(df: pd.DataFrame, left: int = 3, right: int = 3):
    highs = df["high"].astype(float).values
    lows = df["low"].astype(float).values
    n = len(df)
    swing_highs, swing_lows = [], []
    for i in range(left, n - right):
        window_h = highs[i - left : i + right + 1]
        if highs[i] >= window_h.max() and highs[i] > highs[i - 1] and highs[i] > highs[i + 1]:
            swing_highs.append({"index": i, "price": float(highs[i]), "kind": "high"})
        window_l = lows[i - left : i + right + 1]
        if lows[i] <= window_l.min() and lows[i] < lows[i - 1] and lows[i] < lows[i + 1]:
            swing_lows.append({"index": i, "price": float(lows[i]), "kind": "low"})
    return swing_highs, swing_lows

def cluster_levels(swings, tolerance_pct: float = 0.15, atr_series=None, min_touches: int = 2):
    if not swings:
        return []
    sorted_swings = sorted(swings, key=lambda x: x["price"])
    clusters = []
    for s in sorted_swings:
        price = s["price"]
        placed = False
        for cluster in clusters:
            ref = np.mean([c["price"] for c in cluster])
            tol = ref * (tolerance_pct / 100.0)
            if atr_series is not None and s["index"] < len(atr_series):
                atr_val = float(atr_series.iloc[s["index"]])
                if not np.isnan(atr_val):
                    tol = max(tol, atr_val * 0.5)
            if abs(price - ref) <= tol:
                cluster.append(s)
                placed = True
                break
        if not placed:
            clusters.append([s])
    levels = []
    for cluster in clusters:
        prices = [c["price"] for c in cluster]
        indices = [c["index"] for c in cluster]
        avg_price = float(np.mean(prices))
        touches = len(cluster)
        if touches < min_touches:
            continue
        levels.append({"price": avg_price, "touches": touches, "first_index": min(indices), "last_index": max(indices), "indices": indices, "strength": min(1.0, touches / 5.0 + 0.2), "tolerance": avg_price * (tolerance_pct / 100.0)})
    return levels

def volume_ma(df: pd.DataFrame, period: int = 20) -> pd.Series:
    return df["volume"].astype(float).rolling(period, min_periods=1).mean()
