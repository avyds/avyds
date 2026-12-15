from __future__ import annotations

import numpy as np
import pandas as pd

try:
    from signalo.core.data_pipeline import _normalise_ohlcv, _parse_timestamp
except ImportError:
    def _parse_timestamp(values):
        return pd.to_datetime(values, utc=True, errors="raise")

    def _normalise_ohlcv(raw):
        df = raw.copy()
        aliases = {"timestamp": "open_time", "time": "open_time", "o": "open", "h": "high", "l": "low", "c": "close", "v": "volume"}
        df = df.rename(columns={k: v for k, v in aliases.items() if k in df.columns and v not in df.columns})
        required = ["open_time", "open", "high", "low", "close", "volume"]
        missing = [x for x in required if x not in df.columns]
        if missing:
            raise ValueError(f"Missing OHLCV columns: {', '.join(missing)}")
        df["open_time"] = _parse_timestamp(df["open_time"])
        if "close_time" in df.columns:
            df["close_time"] = _parse_timestamp(df["close_time"])
        for col in ["open", "high", "low", "close", "volume"]:
            df[col] = pd.to_numeric(df[col], errors="coerce")
        return df[required + (["close_time"] if "close_time" in df.columns else [])]


def validate_candles(raw: pd.DataFrame, min_history: int = 30) -> tuple[pd.DataFrame, list[str]]:
    if not isinstance(raw, pd.DataFrame) or raw.empty:
        raise ValueError("No market candles were received")
    if "open_time" in raw.columns:
        raw_times = _parse_timestamp(raw["open_time"])
        if raw_times.duplicated().any() or not raw_times.is_monotonic_increasing:
            raise ValueError("Candle timestamps must be unique and chronological")
    df = _normalise_ohlcv(raw)
    warnings: list[str] = []
    if len(df) < min_history:
        raise ValueError(f"Insufficient candle history: {len(df)} available; at least {min_history} required")
    prices = df[["open", "high", "low", "close"]].to_numpy(float)
    if not np.isfinite(prices).all() or (prices <= 0).any():
        raise ValueError("OHLC contains missing, non-finite, or non-positive prices")
    bad = (df.high < df[["open", "close"]].max(axis=1)) | (df.low > df[["open", "close"]].min(axis=1)) | (df.high < df.low)
    if bad.any():
        raise ValueError(f"OHLC relationships are invalid in {int(bad.sum())} candle(s)")
    if df.open_time.duplicated().any() or not df.open_time.is_monotonic_increasing:
        raise ValueError("Candle timestamps must be unique and chronological")
    if len(df) < min_history * 2:
        warnings.append(f"limited_history:{len(df)} candles")
    return df.reset_index(drop=True), warnings
