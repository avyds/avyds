from __future__ import annotations

import json
import urllib.parse
import urllib.request
from datetime import datetime, timezone

import pandas as pd

from .config import DEFAULT_CONFIG
from .data_validation import validate_candles

try:
    from signalo.core.data_pipeline import CandleCrawler, _normalise_ohlcv
except ImportError:
    CandleCrawler = None
    _normalise_ohlcv = None

try:
    from signalo.core.timeframe_registry import normalize_timeframe, validate_binance_timeframe
except ImportError:
    def normalize_timeframe(value):
        return str(value).strip().lower()

    def validate_binance_timeframe(value):
        canonical = normalize_timeframe(value)
        supported = {"1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"}
        return {"valid": canonical in supported, "canonical": canonical, "supported_intervals": sorted(supported)}

try:
    from signalo.strategies.alirezastrategy.strategy_rules import closed_candles_only
except ImportError:
    def closed_candles_only(frame, timeframe=None):
        if frame.empty or "close_time" not in frame.columns:
            return frame
        now = pd.Timestamp.now(tz="UTC")
        close_times = pd.to_datetime(frame["close_time"], utc=True, errors="coerce")
        return frame.loc[close_times <= now].copy()


def normalize_symbol(symbol, market):
    value = str(symbol or "").strip()
    if not value:
        raise ValueError("Symbol must not be empty")
    if market.lower() in {"crypto", "cryptocurrency"}:
        value = value.upper()
        if not any(value.endswith(q) and len(value) > len(q) for q in ("USDT", "USDC", "BUSD", "BTC", "ETH", "FDUSD", "IRT", "IRR")):
            value += "USDT"
    return value


def validate_request(symbol, timeframe, analysis_candles, chart_candles, market):
    if market.lower() in {"crypto", "cryptocurrency"}:
        info = validate_binance_timeframe(timeframe)
        if not info["valid"]:
            raise ValueError(f"INVALID_TIMEFRAME: {timeframe}; supported={','.join(info['supported_intervals'])}")
        timeframe = info["canonical"]
    else:
        timeframe = normalize_timeframe(timeframe)
        if timeframe not in {"1m", "2m", "5m", "15m", "30m", "1h", "1d"}:
            raise ValueError("Yahoo interval unsupported by the configured CandleCrawler; use one of 1m,2m,5m,15m,30m,1h,1d")
    if isinstance(analysis_candles, bool) or int(analysis_candles) != analysis_candles or int(analysis_candles) < DEFAULT_CONFIG.min_history:
        raise ValueError(f"analysis_candles must be an integer >= {DEFAULT_CONFIG.min_history}")
    if isinstance(chart_candles, bool) or int(chart_candles) != chart_candles or int(chart_candles) < 15:
        raise ValueError("chart_candles must be an integer >= 15")
    if int(chart_candles) > int(analysis_candles):
        raise ValueError("chart_candles cannot exceed analysis_candles")
    return normalize_symbol(symbol, market), timeframe


def _binance_klines(symbol, timeframe, count):
    limit = min(max(int(count) + 1, 31), 1000)
    query = urllib.parse.urlencode({"symbol": symbol, "interval": timeframe, "limit": limit})
    hosts = ("api.binance.com", "data-api.binance.vision", "api1.binance.com", "api2.binance.com", "api3.binance.com")
    last_error = None
    for host in hosts:
        url = f"https://{host}/api/v3/klines?{query}"
        request = urllib.request.Request(url, headers={"User-Agent": "CandlePattern/1.0"})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                rows = json.loads(response.read().decode("utf-8"))
            break
        except Exception as exc:
            last_error = exc
    else:
        raise last_error
    if not isinstance(rows, list) or not rows:
        raise ValueError("Binance returned no klines")
    columns = ["open_time", "open", "high", "low", "close", "volume", "close_time", "quote_volume", "trades", "taker_base_volume", "taker_quote_volume", "ignored"]
    frame = pd.DataFrame(rows, columns=columns)
    for col in ("open", "high", "low", "close", "volume"):
        frame[col] = pd.to_numeric(frame[col], errors="coerce")
    frame["open_time"] = pd.to_datetime(frame["open_time"], unit="ms", utc=True)
    frame["close_time"] = pd.to_datetime(frame["close_time"], unit="ms", utc=True)
    frame.attrs["data_source"] = url
    return frame[["open_time", "close_time", "open", "high", "low", "close", "volume"]]


def fetch_closed(symbol, timeframe, count, market):
    warnings = []
    closed = None
    source = "unknown"
    if CandleCrawler is not None and _normalise_ohlcv is not None:
        try:
            raw = CandleCrawler(timeout=20).get_klines(market, symbol, timeframe, int(count) + 1)
            source = str(raw.attrs.get("data_source", "unknown"))
            closed = closed_candles_only(_normalise_ohlcv(raw), timeframe)
            closed = closed.tail(int(count)).reset_index(drop=True)
            closed.attrs.update(raw.attrs)
        except Exception as exc:
            warnings.append(f"CandleCrawler_failed:{type(exc).__name__}")
            closed = None
    if closed is None and market.lower() in {"crypto", "cryptocurrency"}:
        raw = _binance_klines(symbol, timeframe, count)
        source = str(raw.attrs.get("data_source", "Binance Spot REST API /api/v3/klines"))
        closed = closed_candles_only(raw, timeframe).tail(int(count)).reset_index(drop=True)
    if closed is None:
        raise RuntimeError("All market data sources failed for the requested symbol/timeframe")
    df, more_warnings = validate_candles(closed, min_history=DEFAULT_CONFIG.min_history)
    warnings.extend(more_warnings)
    if len(df) < int(count):
        warnings.append(f"fewer_closed_candles_than_requested:{len(df)}/{count}")
    df.attrs["data_source"] = source
    df.attrs["retrieved_at_utc"] = datetime.now(timezone.utc).isoformat()
    return df, source, warnings
