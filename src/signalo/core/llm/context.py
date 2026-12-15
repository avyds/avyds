"""Deterministic, grounded context for the advisory LLM.

Only computed numbers are passed: OHLC tail, indicator snapshot, news scores
and the accepted-model summary. No free-form text, no future data.
"""
from __future__ import annotations

import hashlib
import json
import math
from typing import Any, Mapping


def _finite(value: Any, default: float | None = None) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) else default


def _round(value: float | None, digits: int = 6) -> float | None:
    if value is None:
        return None
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return None


def build_llm_context(
    df,
    *,
    market: str,
    symbol: str,
    timeframe: str,
    current_price: float,
    news: Mapping[str, Any] | None = None,
    model_results: Mapping[str, Any] | None = None,
    accepted_names: list[str] | None = None,
    indicator_snapshot: Mapping[str, Any] | None = None,
    tail_candles: int = 12,
) -> dict[str, Any]:
    news = dict(news or {})
    model_results = dict(model_results or {})
    accepted = list(accepted_names or [])

    # --- OHLC tail (oldest -> newest, truncated) ---
    tail: list[dict[str, Any]] = []
    try:
        frame = df.tail(int(tail_candles)) if hasattr(df, "tail") else []
        for _, row in frame.iterrows():  # type: ignore[union-attr]
            get = row.get if hasattr(row, "get") else (lambda k, d=None: row[k] if k in row else d)
            o = _finite(get("open"))
            h = _finite(get("high"))
            l = _finite(get("low"))
            c = _finite(get("close"))
            v = _finite(get("volume"), 0.0) or 0.0
            if o is None or h is None or l is None or c is None:
                continue
            tail.append(
                {"o": _round(o), "h": _round(h), "l": _round(l), "c": _round(c), "v": _round(max(0.0, v))}
            )
    except Exception:
        tail = []

    # --- Indicator snapshot (already-computed, finite only) ---
    snap: dict[str, Any] = {}
    for key in ("rsi14", "macd", "macd_signal", "ema12", "ema26", "atr14", "bb_width", "channel_pos"):
        snap[key] = _round(_finite((indicator_snapshot or {}).get(key)))
    if snap.get("ema12") is not None and snap.get("ema26") is not None and current_price:
        try:
            snap["ema_spread_pct"] = _round((snap["ema12"] - snap["ema26"]) / current_price * 100)
        except ZeroDivisionError:
            snap["ema_spread_pct"] = None
    else:
        snap["ema_spread_pct"] = None

    # --- News (scores only) ---
    news_block = {
        "asset_score": _round(_finite(news.get("asset_score"), 0.0) or 0.0, 4),
        "market_score": _round(_finite(news.get("market_score"), 0.0) or 0.0, 4),
        "confidence": _round(_finite(news.get("confidence"), 0.0) or 0.0, 2),
        "overall": str(news.get("overall") or "neutral")[:16],
        "total_news": int(news.get("total_news") or 0),
    }

    # --- Accepted models summary (no full payloads) ---
    models: list[dict[str, Any]] = []
    for name in accepted[:8]:
        raw = model_results.get(name)
        if not isinstance(raw, Mapping):
            continue
        pred = _finite(raw.get("prediction"))
        models.append(
            {
                "name": str(name)[:64],
                "prediction": _round(pred),
                "direction_accuracy": _round(_finite(raw.get("direction_accuracy")), 4),
                "passed": bool(raw.get("passed")),
            }
        )

    context: dict[str, Any] = {
        "market": str(market)[:16],
        "symbol": str(symbol)[:32],
        "timeframe": str(timeframe)[:8],
        "current_price": _round(_finite(current_price)),
        "candles_used": int(len(df)) if hasattr(df, "__len__") else 0,
        "ohlc_tail": tail,
        "indicators": snap,
        "news": news_block,
        "accepted_models": models,
    }
    return context


def context_hash(context: Mapping[str, Any]) -> str:
    canonical = json.dumps(context, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]
