"""Host-project data access for scalp strategies.

The historical/backtest API deliberately returns closed candles only. The live
scalp API returns the requested number of closed candles plus the currently
forming candle, if the exchange has published it. No other strategy family is
changed by this module.
"""
from __future__ import annotations

from typing import Any
from pathlib import Path

import pandas as pd

from signalo.paths import REPO_ROOT
PROJECT_ROOT = REPO_ROOT
class DataAccessError(RuntimeError):
    """Raised when a required host dependency is missing or data is invalid."""


def validate_timeframe(timeframe: str) -> dict[str, Any]:
    try:
        from signalo.core.timeframe_registry import validate_binance_timeframe
    except ImportError as e:
        raise DataAccessError(
            "timeframe_registry is required but not importable from signalo.core. "
            "Install the package (pip install -e .) so the core modules resolve."
        ) from e
    info = validate_binance_timeframe(timeframe)
    if not info.get("valid"):
        raise DataAccessError(f"Invalid Binance timeframe: {timeframe!r} ({info})")
    return info


def _fetch_raw(symbol: str, timeframe: str, total_candles: int, source: str) -> pd.DataFrame:
    validate_timeframe(timeframe)
    try:
        from signalo.core.data_pipeline import CandleCrawler, _normalise_ohlcv
    except ImportError as e:
        raise DataAccessError(
            "data_pipeline is required but not importable from signalo.core. "
            "Install the package (pip install -e .) so the core modules resolve."
        ) from e
    if source != "binance":
        raise DataAccessError(f"Unsupported data source for scalp: {source!r}")
    raw = CandleCrawler().get_crypto_klines(
        symbol=symbol, interval=timeframe, total_candles=int(total_candles)
    )
    if raw is None or (isinstance(raw, pd.DataFrame) and raw.empty):
        raise DataAccessError(f"No klines returned for {symbol} {timeframe}")
    df = _normalise_ohlcv(raw)
    if df.empty:
        raise DataAccessError("OHLCV empty after normalisation")
    return df


def _closed_candle_filter():
    try:
        from signalo.strategies.alirezastrategy.strategy_rules import closed_candles_only
    except ImportError as e:
        raise DataAccessError(
            "alirezastrategy.strategy_rules.closed_candles_only is required. "
            "Refusing to classify candles without the project's timeframe rules."
        ) from e
    return closed_candles_only


def fetch_closed_ohlcv(
    symbol: str,
    timeframe: str,
    total_candles: int,
    source: str = "binance",
) -> pd.DataFrame:
    """Fetch, normalise, and keep only fully closed candles (history/backtest)."""
    raw = _fetch_raw(symbol, timeframe, total_candles, source)
    closed = _closed_candle_filter()(raw, timeframe)
    closed.attrs.update(raw.attrs)
    closed.attrs["excluded_unclosed_candles"] = int(
        getattr(closed, "attrs", {}).get("excluded_unclosed_candles", 0) or 0
    )
    closed.attrs["candles_received"] = len(raw)
    closed.attrs["open_candle_included"] = False
    if closed.empty:
        raise DataAccessError("No closed candles available after closed_candles_only filter")
    return closed.tail(int(total_candles)).reset_index(drop=True)


def fetch_scalp_ohlcv(
    symbol: str,
    timeframe: str,
    closed_candles: int,
    source: str = "binance",
) -> pd.DataFrame:
    """Fetch closed history plus the currently-forming bar for live scalp analysis.

    ``closed_candles`` means the number of complete historical candles; an
    exchange-provided current candle is appended as one additional row. Its
    OHLCV values can change until the timeframe closes, so callers must use this
    function only for live detection, never for historical backtests.
    """
    count = int(closed_candles)
    if count < 1:
        raise DataAccessError("closed_candles must be a positive integer")

    # Ask for one extra row so the requested number of *closed* candles is not
    # reduced when Binance's response also contains its current open candle.
    raw = _fetch_raw(symbol, timeframe, count + 1, source)
    closed_filter = _closed_candle_filter()
    closed = closed_filter(raw, timeframe)
    open_rows = raw.loc[~raw["open_time"].isin(closed["open_time"])].copy()
    # Do not accidentally include future-dated rows; the most recent eligible
    # non-closed row is the exchange's in-progress candle.
    now = pd.Timestamp.now(tz="UTC")
    open_rows = open_rows.loc[pd.to_datetime(open_rows["open_time"], utc=True) <= now]
    current = open_rows.tail(1)
    out = closed.tail(count).copy()
    has_current = not current.empty
    if has_current:
        out = pd.concat([out, current], ignore_index=True)

    out = out.sort_values("open_time").drop_duplicates("open_time", keep="last").reset_index(drop=True)
    out.attrs.update(raw.attrs)
    out.attrs["candles_received"] = len(raw)
    out.attrs["closed_candles_used"] = min(len(closed), count)
    out.attrs["open_candle_included"] = bool(has_current)
    out.attrs["open_candle_timestamp"] = str(current["open_time"].iloc[-1]) if has_current else None
    out.attrs["excluded_unclosed_candles"] = int(len(open_rows))
    if out.empty:
        raise DataAccessError("No candles available after normalisation")
    return out
