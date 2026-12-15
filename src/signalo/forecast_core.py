"""Pure forecast computation shared by the legacy CLI and the future worker.

This module must not write files, use Redis/network clients directly, or import
``signalo.saas.result_builder``. Reading a caller-provided CSV or the leverage
dataset is the only allowed I/O.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from signalo.core.data_pipeline import CandleCrawler
from signalo.core.indi import IndicatorPredictor, indicators
from signalo.core.leverage import LeverageModel
from signalo.core.models import ForecastEngine, accepted_predictions
from signalo.core.newsSentiments import MarketNewsAnalyzer
from signalo.paths import LEVERAGE_DATASET_CSV

SESSIONS = {
    "new_york": "America/New_York",
    "japan": "Asia/Tokyo",
    "california": "America/Los_Angeles",
    "england": "Europe/London",
    "london": "Europe/London",
    "utc": "UTC",
}

DEFAULT_ANALYSES = ("technical", "fundamental", "candle", "indicator")
DEFAULT_METHODS = ("ml", "dl")


@dataclass(frozen=True)
class ForecastParams:
    market: str = "crypto"
    symbol: str = "BTCUSDT"
    timeframe: str = "4h"
    analysis: tuple[str, ...] | str = ()
    method: tuple[str, ...] | str = ()
    candles: int = 5000
    session: str = "utc"
    futures: bool = False
    leverage: float = 1.0
    news_mode: str = "live"  # live | off
    news_timeout: float = 12.0
    include_llm: bool = False


def session_filter(df, session="utc"):
    if not session or session.lower() not in SESSIONS:
        return df
    x = df.copy()
    ts = pd.to_datetime(x.open_time, utc=True).dt.tz_convert(
        ZoneInfo(SESSIONS[session.lower()])
    )
    x["local_hour"] = ts.dt.hour
    return x


def _risk(current, target, df, futures=False, leverage=1):
    atr = float(indicators(df).atr14.iloc[-1])
    move = abs(target - current)
    direction = (
        "long"
        if target > current
        else "short"
        if target < current
        else "stayout"
    )
    confidence = min(
        99.0,
        max(1.0, 50 + move / (current + 1e-12) * 2500),
    )
    if direction == "stayout" or move / (current + 1e-12) < 0.001:
        direction = "stayout"
    risk_dist = (
        min(max(atr * 0.75, current * 0.002), move / 2)
        if move
        else atr
    )
    risk_dist = max(risk_dist, current * 0.0005)
    sl = (
        current - risk_dist
        if direction == "long"
        else current + risk_dist
        if direction == "short"
        else current
    )
    tps = (
        [
            current + (move * k / 3 if direction == "long" else -move * k / 3)
            for k in (1, 2, 3)
        ]
        if direction != "stayout"
        else []
    )
    rr = round(move / risk_dist, 2) if risk_dist else 0.0
    return {
        "operation": direction,
        "entry": current,
        "stop_loss": sl,
        "take_profits": tps,
        "risk_reward": rr,
        "leverage": round(float(leverage), 2) if futures else None,
        "confidence_pct": round(confidence, 2),
        "futures": bool(futures),
    }


def auto_leverage(df, news, accepted, operation, risk_reward, futures=False):
    confidence = (
        float(
            np.mean(
                [r.get("direction_accuracy", 0.0) for r in accepted.values()]
            )
            * 100
        )
        if accepted
        else 0.0
    )
    score = .55 * news.get("asset_score", 0) + .45 * news.get("market_score", 0)
    model = LeverageModel(LEVERAGE_DATASET_CSV).fit()
    return model.recommend(
        df,
        news_score=score,
        news_confidence=news.get("confidence", 0),
        signal_confidence=confidence,
        risk_reward=risk_reward,
        operation=operation,
        futures=futures,
    )


def load_candles(
    params: ForecastParams,
    *,
    raw_csv: str | Path | None = None,
    fixture_csv: str | Path | None = None,
    crawler: CandleCrawler | None = None,
) -> tuple[pd.DataFrame, str]:
    """Load candles without writing anything to disk."""
    if raw_csv is not None and fixture_csv is not None:
        raise ValueError("raw_csv and fixture_csv are mutually exclusive")

    if raw_csv is not None:
        df = pd.read_csv(raw_csv)
        data_source = "local_csv"
        return session_filter(df, params.session), data_source

    if fixture_csv is not None:
        df = pd.read_csv(fixture_csv).tail(int(params.candles))
        data_source = "fixture"
        return session_filter(df, params.session), data_source

    active_crawler = crawler or CandleCrawler()
    raw_df = active_crawler.get_klines(
        params.market,
        params.symbol,
        params.timeframe,
        params.candles,
    )
    data_source = raw_df.attrs.get("data_source", "unknown")
    df = session_filter(raw_df, params.session)
    # Only scalar metadata belongs in attrs: pandas compares attrs during every
    # concat/finalize, and a non-scalar value such as a DataFrame makes that
    # comparison raise "The truth value of a DataFrame is ambiguous". Callers
    # that need the unfiltered frame (the legacy CLI) rebuild it from df by
    # dropping the session-only ``local_hour`` column.
    df.attrs["data_source"] = data_source
    return df, data_source


def _normalise_values(value, default: tuple[str, ...]) -> list[str]:
    if isinstance(value, str):
        values = [part.strip().lower() for part in value.split(",") if part.strip()]
    else:
        values = [
            str(part).strip().lower()
            for part in (value or ())
            if str(part).strip()
        ]
    return values or list(default)


def _split_llm_request(
    analysis_value: tuple[str, ...] | str,
    include_llm: bool,
) -> tuple[list[str], bool]:
    """Separate the opt-in LLM flag from the numeric ensemble analyses.

    ``llm`` may arrive either as an explicit ``include_llm`` flag (SaaS wire)
    or as an ``analysis`` token (legacy CLI ``--analysis technical,llm``).
    It never enters the numeric ensemble; it only triggers the advisory
    block computed after the ensemble.
    """
    if isinstance(analysis_value, str):
        raw = [part.strip().lower() for part in analysis_value.split(",") if part.strip()]
    else:
        raw = [str(part).strip().lower() for part in (analysis_value or ()) if str(part).strip()]
    want = bool(include_llm) or "llm" in raw
    analyses = [item for item in raw if item != "llm"]
    return analyses, want


def _neutral_news() -> dict:
    return {
        "avg_score": 0.0,
        "asset_score": 0.0,
        "market_score": 0.0,
        "total_news": 0,
        "asset_news": 0,
        "confidence": 0.0,
        "overall": "neutral",
        "status": "NEWS_OFFLINE",
    }


def compute_forecast(
    df: pd.DataFrame,
    params: ForecastParams,
    *,
    data_source: str,
    run_id: str,
    window: int | None = None,
    llm_config=None,
    llm_client=None,
) -> dict:
    """Compute the legacy forecast result in memory, without creating files."""
    if len(df) < 50:
        raise ValueError("INSUFFICIENT_DATA")

    window = int(window or min(32, max(10, len(df) // 10)))
    raw_analyses, want_llm = _split_llm_request(params.analysis, bool(getattr(params, "include_llm", False)))
    analyses = [a for a in _normalise_values(raw_analyses or list(DEFAULT_ANALYSES), DEFAULT_ANALYSES)]
    # Guard: an explicit empty analysis ([]) means defaults; a request that
    # only asked for llm still runs the default numeric ensemble.
    if not raw_analyses:
        analyses = list(DEFAULT_ANALYSES)
    methods = _normalise_values(params.method, DEFAULT_METHODS)

    mode = str(params.news_mode).lower()
    if mode == "off":
        news = _neutral_news()
    elif mode == "live":
        news = MarketNewsAnalyzer(timeout=params.news_timeout).score(
            params.symbol,
            params.market,
        )
    else:
        raise ValueError("INVALID_NEWS_MODE")

    news_score = .55 * news.get("asset_score", 0) + .45 * news.get(
        "market_score", 0
    )
    engine = ForecastEngine(df, window=window)
    model_results = {}
    for method in methods:
        for analysis in analyses:
            key = f"{method}_{analysis}"
            try:
                if analysis in {"indicator", "indi"}:
                    r = IndicatorPredictor(window).predict(df, method)[method]
                elif analysis in {"candle", "pattern", "candle_pattern"}:
                    r = engine.candle_pattern(method)
                elif analysis == "fundamental":
                    r = engine.fundamental(method)
                elif analysis == "technical":
                    r = engine.technical(method)
                else:
                    continue
                model_results[key] = r
            except Exception as exc:
                model_results[key] = {"error": str(exc), "passed": False}

    current = float(df.close.iloc[-1])
    accepted = accepted_predictions(model_results)
    valid = list(accepted.values())
    preds = [float(r["prediction"]) for r in valid]
    target = (
        float(np.median(preds))
        if preds
        else current * (1 + news_score * .01)
    )
    target *= 1 + news_score * .003
    preliminary = _risk(current, target, df, False, 1)
    leverage_result = auto_leverage(
        df,
        news,
        accepted,
        preliminary["operation"],
        preliminary["risk_reward"],
        params.futures,
    )
    # A fresh RandomForest fit can differ in the last floating-point bits.
    # Round its reported training metrics so fixed-input runs are repeatable.
    training_metrics = leverage_result.get("training_metrics")
    if isinstance(training_metrics, dict):
        leverage_result["training_metrics"] = {
            key: round(value, 12) if isinstance(value, float) else value
            for key, value in training_metrics.items()
        }
    risk = _risk(
        current,
        target,
        df,
        params.futures,
        leverage_result["applied_leverage"] if params.futures else 1,
    )
    accuracy = {
        key: {
            name: result.get(name)
            for name in ["r2", "mae", "rmse", "direction_accuracy", "passed"]
        }
        for key, result in model_results.items()
    }

    return {
        "run_id": run_id,
        "market": params.market,
        "symbol": params.symbol,
        "timeframe": params.timeframe,
        "session": params.session,
        "data_source": data_source,
        "candles": len(df),
        "analysis": analyses,
        "methods": methods,
        "current_price": current,
        "target_price": target,
        "news": news,
        "models": model_results,
        "accepted_models": list(accepted),
        "rejected_models": [
            key for key in model_results if key not in accepted
        ],
        "test_accuracy": accuracy,
        "risk": risk,
        "leverage_analysis": leverage_result,
        "quality_gate": {
            "used_models": len(valid),
            "total_models": len(model_results),
            "all_passed": bool(valid),
            "policy": "only explicit passed=true models enter target ensemble",
        },
        "llm": _compute_llm_block(
            df,
            params,
            want_llm=want_llm,
            current=current,
            news=news,
            model_results=model_results,
            accepted=accepted,
            llm_config=llm_config,
            llm_client=llm_client,
        ),
    }


def _indicator_snapshot(df: pd.DataFrame) -> dict:
    try:
        ind = indicators(df)
        row = ind.iloc[-1]
    except Exception:
        return {}
    snapshot: dict = {}
    for key in ("rsi14", "macd", "macd_signal", "ema12", "ema26", "atr14", "bb_width", "channel_pos"):
        try:
            value = float(row.get(key)) if hasattr(row, "get") else float(row[key])
        except (KeyError, TypeError, ValueError):
            continue
        import math as _math

        snapshot[key] = value if _math.isfinite(value) else None
    return snapshot


def _compute_llm_block(
    df: pd.DataFrame,
    params: ForecastParams,
    *,
    want_llm: bool,
    current: float,
    news: dict,
    model_results: dict,
    accepted: dict,
    llm_config=None,
    llm_client=None,
) -> dict | None:
    """Compute the advisory LLM block without touching numeric results.

    Returns ``None`` when the caller did not opt in, so legacy consumers
    see no change. Otherwise always returns a status dict (ok/disabled/
    offline/insufficient_data/invalid) and never raises for LLM reasons.
    """
    if not want_llm:
        return None
    try:
        from signalo.core.llm.analyst import analyze_llm
        from signalo.core.llm.config import LlmConfig
    except Exception:
        return {
            "status": "offline",
            "direction": "unknown",
            "confidence_pct": 0.0,
            "summary_fa": "سرویس تحلیل تکمیلی در دسترس نیست.",
            "reasons": [],
            "risks": [],
            "model": "unknown",
            "prompt_version": "llm-prompt-v1",
            "input_hash": None,
            "latency_ms": 0,
        }
    cfg = llm_config if llm_config is not None else LlmConfig.from_env()
    try:
        return analyze_llm(
            df,
            market=params.market,
            symbol=params.symbol,
            timeframe=params.timeframe,
            current_price=float(current),
            news=news,
            model_results=model_results,
            accepted_names=list(accepted or []),
            indicator_snapshot=_indicator_snapshot(df),
            config=cfg,
            client=llm_client,
        )
    except Exception:
        return {
            "status": "invalid",
            "direction": "unknown",
            "confidence_pct": 0.0,
            "summary_fa": "پاسخ تحلیل تکمیلی نامعتبر بود و نادیده گرفته شد.",
            "reasons": [],
            "risks": [],
            "model": getattr(cfg, "model", "unknown")[:64],
            "prompt_version": "llm-prompt-v1",
            "input_hash": None,
            "latency_ms": 0,
        }
