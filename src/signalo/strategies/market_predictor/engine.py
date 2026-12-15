from __future__ import annotations

import json
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.metrics import (f1_score, mean_absolute_error, mean_squared_error,
                             precision_score, recall_score, r2_score)

from signalo.paths import REPO_ROOT, SAMPLE_CRYPTO_CSV

ROOT = REPO_ROOT
from signalo.core.data_pipeline import CandleCrawler, _normalise_ohlcv  # noqa: E402
from signalo.core.newsSentiments import MarketNewsAnalyzer  # noqa: E402
from signalo.core.timeframe_registry import normalize_timeframe, validate_binance_timeframe  # noqa: E402


@dataclass
class PredictionRequest:
    symbol: str = "BTCUSDT"
    timeframe: str = "1h"
    analysis_type: str = "combined"
    candle_count: int = 1000
    market_type: str = "crypto"
    raw_csv: str | None = None
    futures: bool = False
    risk_profile: str = "medium"
    capital: float = 0.0
    output_dir: str | None = None
    news_mode: str = "live"


@dataclass
class DataBundle:
    candles: pd.DataFrame
    source: str
    requested: int
    warnings: list[str] = field(default_factory=list)


class PredictionEngine:
    """One-request prediction engine; all features use information available at t."""

    def __init__(self, root: Path | None = None):
        self.root = Path(root or ROOT)
        self._news = MarketNewsAnalyzer(timeout=2)

    def load_data(self, request: PredictionRequest, dataframe: pd.DataFrame | None = None) -> DataBundle:
        timeframe_info = validate_binance_timeframe(request.timeframe)
        if not timeframe_info["valid"]:
            raise ValueError("INVALID_TIMEFRAME")
        request.timeframe = normalize_timeframe(request.timeframe)
        requested = max(1, int(request.candle_count))
        warnings: list[str] = []
        if dataframe is not None:
            # Pure in-memory path used by the SaaS worker; no raw CSV is
            # written just to feed the predictor.
            frame = _normalise_ohlcv(dataframe)
            source = str(getattr(dataframe, "attrs", {}).get("data_source", "memory"))
            return DataBundle(frame.tail(requested).reset_index(drop=True), source, requested, warnings)
        if request.raw_csv:
            path = Path(request.raw_csv)
            if not path.is_absolute():
                path = self.root / path
            df = _normalise_ohlcv(pd.read_csv(path))
            return DataBundle(df.tail(requested).reset_index(drop=True), "local_csv", requested, warnings)

        try:
            df = CandleCrawler(timeout=15).get_klines(
                request.market_type, request.symbol, request.timeframe, requested
            )
            return DataBundle(df, str(df.attrs.get("data_source", "provider")), requested, warnings)
        except Exception as exc:
            fallback = SAMPLE_CRYPTO_CSV
            if request.market_type.lower() == "crypto" and fallback.exists():
                warnings.append(f"provider_unavailable:{type(exc).__name__}")
                df = _normalise_ohlcv(pd.read_csv(fallback)).tail(requested).reset_index(drop=True)
                return DataBundle(df, f"local_fallback:{fallback.name}", requested, warnings)
            raise RuntimeError(f"market data unavailable: {exc}") from exc

    @staticmethod
    def _features(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
        """Build causal features. No backfill or full-sample scaling is used."""
        x = df.copy()
        close, high, low, open_, volume = [x[c].astype(float) for c in ("close", "high", "low", "open", "volume")]
        ret = close.pct_change()
        x["return_1"] = ret
        x["return_3"] = close.pct_change(3)
        x["return_12"] = close.pct_change(12)
        x["range_pct"] = (high - low) / close.replace(0, np.nan)
        x["body_pct"] = (close - open_) / open_.replace(0, np.nan)
        x["upper_wick"] = (high - np.maximum(open_, close)) / close.replace(0, np.nan)
        x["lower_wick"] = (np.minimum(open_, close) - low) / close.replace(0, np.nan)
        x["close_position"] = (close - low) / (high - low).replace(0, np.nan)
        x["volume_change"] = volume.pct_change()
        x["volume_z"] = (volume - volume.rolling(20).mean()) / volume.rolling(20).std()
        x["sma_10"] = close.rolling(10).mean() / close - 1
        x["sma_30"] = close.rolling(30).mean() / close - 1
        x["ema_12"] = close.ewm(span=12, adjust=False).mean() / close - 1
        x["ema_26"] = close.ewm(span=26, adjust=False).mean() / close - 1
        delta = close.diff()
        gain = delta.clip(lower=0).rolling(14).mean()
        loss = (-delta.clip(upper=0)).rolling(14).mean()
        x["rsi"] = 100 - 100 / (1 + gain / loss.replace(0, np.nan))
        x["macd"] = x["ema_12"] - x["ema_26"]
        tr = pd.concat([(high - low), (high - close.shift()).abs(), (low - close.shift()).abs()], axis=1).max(axis=1)
        x["atr_pct"] = tr.rolling(14).mean() / close
        vol20 = ret.rolling(20).std()
        x["volatility"] = vol20
        mid = close.rolling(20).mean()
        sd = close.rolling(20).std()
        x["bb_position"] = (close - mid) / (2 * sd).replace(0, np.nan)
        x["trend_strength"] = (close.ewm(span=12, adjust=False).mean() - close.ewm(span=26, adjust=False).mean()) / close
        x = x.replace([np.inf, -np.inf], np.nan)
        names = [c for c in x.columns if c not in {"open_time", "close_time", "open", "high", "low", "close", "volume"}]
        return x, names

    @staticmethod
    def _pattern_features(features: pd.DataFrame) -> list[str]:
        return ["body_pct", "upper_wick", "lower_wick", "range_pct", "close_position", "volume_change"]

    @staticmethod
    def _samples(features: pd.DataFrame, names: list[str], window: int, horizon: int):
        clean = features.dropna(subset=names).copy()
        rows, y, refs, timestamps = [], [], [], []
        for end in range(window, len(clean) - horizon + 1):
            rows.append(clean[names].iloc[end - window:end].to_numpy(float).ravel())
            y.append(float(clean.close.iloc[end + horizon - 1]))
            refs.append(float(clean.close.iloc[end - 1]))
            timestamps.append(clean.open_time.iloc[end - 1])
        return np.asarray(rows), np.asarray(y), np.asarray(refs), timestamps

    @staticmethod
    def _model(name: str, seed: int = 42):
        if name == "hist_gradient_boosting":
            return HistGradientBoostingRegressor(max_iter=180, learning_rate=.05, max_leaf_nodes=15, l2_regularization=.02, random_state=seed)
        return RandomForestRegressor(n_estimators=120, max_depth=8, min_samples_leaf=3, random_state=seed, n_jobs=1)

    @staticmethod
    def _direction(y: np.ndarray, ref: np.ndarray, neutral: float = .001):
        change = (y - ref) / np.maximum(np.abs(ref), 1e-12)
        return np.where(change > neutral, 1, np.where(change < -neutral, -1, 0))

    @classmethod
    def _metrics(cls, y: np.ndarray, pred: np.ndarray, ref: np.ndarray) -> dict[str, Any]:
        if not len(y):
            return {"mae": None, "rmse": None, "r2": None, "directional_accuracy": None, "precision": None, "recall": None, "f1": None}
        actual = cls._direction(y, ref)
        guessed = cls._direction(pred, ref)
        return {
            "mae": float(mean_absolute_error(y, pred)),
            "rmse": float(np.sqrt(mean_squared_error(y, pred))),
            "r2": float(r2_score(y, pred)) if len(y) > 1 else 0.0,
            "directional_accuracy": float(np.mean(actual == guessed)),
            "precision": float(precision_score(actual, guessed, average="macro", zero_division=0)),
            "recall": float(recall_score(actual, guessed, average="macro", zero_division=0)),
            "f1": float(f1_score(actual, guessed, average="macro", zero_division=0)),
        }

    @classmethod
    def _walk_forward(cls, X, y, refs, candidates):
        n = len(y)
        if n < 30:
            return {name: {"folds": 0, "directional_accuracy": None} for name in candidates}
        test = max(8, n // 6)
        train = max(20, n // 2)
        results = {name: [] for name in candidates}
        start = train
        while start + test <= n:
            for name in candidates:
                model = cls._model(name)
                model.fit(X[:start], y[:start])
                pred = model.predict(X[start:start + test])
                results[name].append(cls._metrics(y[start:start + test], pred, refs[start:start + test]))
            start += test
        output = {}
        for name, folds in results.items():
            output[name] = {
                "folds": len(folds),
                "mae": float(np.mean([f["mae"] for f in folds])) if folds else None,
                "rmse": float(np.mean([f["rmse"] for f in folds])) if folds else None,
                "directional_accuracy": float(np.mean([f["directional_accuracy"] for f in folds])) if folds else None,
                "f1": float(np.mean([f["f1"] for f in folds])) if folds else None,
            }
        return output

    @classmethod
    def _fit_horizon(cls, features, names, window, horizon):
        X, y, refs, timestamps = cls._samples(features, names, window, horizon)
        if len(y) < 12:
            return {"status": "insufficient_data", "samples": int(len(y)), "horizon": horizon}
        split = max(1, min(len(y) - 1, int(len(y) * .8)))
        candidates = ["hist_gradient_boosting", "random_forest"]
        wf = cls._walk_forward(X, y, refs, candidates)
        ranking = sorted(candidates, key=lambda n: (
            -(wf[n]["directional_accuracy"] if wf[n]["directional_accuracy"] is not None else 0),
            wf[n]["rmse"] if wf[n]["rmse"] is not None else float("inf")))
        selected = ranking[0]
        model = cls._model(selected)
        model.fit(X[:split], y[:split])
        test_pred = model.predict(X[split:])
        test_metrics = cls._metrics(y[split:], test_pred, refs[split:])
        final_model = cls._model(selected)
        final_model.fit(X, y)
        latest_frame = features.dropna(subset=names)
        latest_x = latest_frame[names].iloc[-window:].to_numpy(float).reshape(1, -1)
        latest = final_model.predict(latest_x)[0]
        return {
            "status": "ok", "horizon": horizon, "samples": int(len(y)), "train_samples": int(split),
            "test_samples": int(len(y) - split), "selected_model": selected,
            "candidates": {k: wf[k] for k in candidates}, "metrics": test_metrics,
            "prediction_close": float(latest), "reference_close": float(refs[-1]),
            "prediction_timestamp": str(timestamps[-1]), "model": final_model,
        }

    @staticmethod
    def _indicator_view(features: pd.DataFrame) -> dict[str, Any]:
        row = features.iloc[-1]
        scores = {
            "trend": float(np.clip(row["trend_strength"] / .02, -1, 1)),
            "momentum": float(np.clip((row["rsi"] - 50) / 25, -1, 1)),
            "volatility": float(np.clip(-row["volatility"] / .03, -1, 0)),
            "channel": float(np.clip(-row["bb_position"] / 2, -1, 1)),
        }
        score = float(np.mean(list(scores.values())))
        direction = "BULLISH" if score > .08 else "BEARISH" if score < -.08 else "NEUTRAL"
        return {"direction": direction, "strength": abs(score), "score": score, "components": scores}

    @staticmethod
    def _candle_view(features: pd.DataFrame, window: int) -> dict[str, Any]:
        names = PredictionEngine._pattern_features(features)
        history = features.dropna(subset=names)
        current = history[names].iloc[-window:].to_numpy(float).ravel()
        distances = []
        for end in range(window, len(history) - 1):
            seq = history[names].iloc[end - window:end].to_numpy(float).ravel()
            distances.append((float(np.linalg.norm(seq - current)), end))
        nearest = sorted(distances)[:5]
        votes = []
        for distance, end in nearest:
            before = float(history.close.iloc[end - 1])
            after = float(history.close.iloc[end])
            votes.append(1 if after > before else -1 if after < before else 0)
        score = float(np.mean(votes)) if votes else 0.0
        return {"direction": "BULLISH" if score > .2 else "BEARISH" if score < -.2 else "NEUTRAL", "strength": abs(score), "similarity": float(1 / (1 + np.mean([x[0] for x in nearest]))) if nearest else 0.0, "nearest_count": len(nearest)}

    def _news_view(self, request: PredictionRequest) -> dict[str, Any]:
        if str(getattr(request, "news_mode", "live")).lower() == "off":
            return {
                "available": False, "fundamental_available": False,
                "direction": "NEUTRAL", "score": 0.0, "confidence": 0.0,
                "items": 0, "warning": "news_disabled",
            }
        try:
            news = self._news.score(request.symbol, request.market_type)
        except Exception as exc:
            return {"available": False, "fundamental_available": False, "direction": "NEUTRAL", "score": 0.0, "confidence": 0.0, "warning": str(exc)}
        score = .55 * float(news.get("asset_score", 0)) + .45 * float(news.get("market_score", 0))
        available = int(news.get("total_news", 0)) > 0
        return {
            "available": available, "fundamental_available": False,
            "direction": "BULLISH" if score > .12 else "BEARISH" if score < -.12 else "NEUTRAL",
            "score": score, "confidence": float(news.get("confidence", 0)) / 100, "items": int(news.get("total_news", 0)),
            "asset_score": news.get("asset_score", 0), "market_score": news.get("market_score", 0),
            "timestamp_alignment": "current_context_only; historical_news_not_joined_to_training_candles",
        }

    @staticmethod
    def _risk(df, direction, confidence, news, risk_profile, capital, predictions):
        close = df.close.astype(float)
        current = float(close.iloc[-1])
        tr = pd.concat([(df.high - df.low).abs(), (df.high - close.shift()).abs(), (df.low - close.shift()).abs()], axis=1).max(axis=1)
        atr = float(tr.tail(14).mean())
        volatility = float(close.pct_change().tail(20).std())
        trend_stability = float(np.clip(1 - close.pct_change().tail(20).std() / .05, 0, 1))
        news_risk = abs(float(news.get("score", 0))) * (1 - float(news.get("confidence", 0)))
        risk_score = float(np.clip(.35 * np.clip(volatility / .03, 0, 1) + .2 * np.clip(atr / current / .05, 0, 1) + .15 * (1 - trend_stability) + .15 * news_risk + .15 * (1 - confidence), 0, 1))
        label = "VERY_HIGH" if risk_score >= .8 else "HIGH" if risk_score >= .6 else "MEDIUM" if risk_score >= .35 else "LOW"
        if direction == "NO TRADE":
            allocation, leverage = 0.0, 1.0
            return {"level": label, "score": risk_score, "atr": atr, "allocation_pct": allocation, "leverage": leverage, "stop_loss": None, "final_target": None, "take_profits": [], "reason": "quality_or_signal_gate"}
        allocation = {"VERY_HIGH": .02, "HIGH": .045, "MEDIUM": .08, "LOW": .13}[label]
        leverage_cap = {"VERY_HIGH": 1.0, "HIGH": 2.0, "MEDIUM": 3.0, "LOW": 5.0}[label]
        leverage = 1.0 if not capital else leverage_cap
        distance = max(atr * {"VERY_HIGH": 2.2, "HIGH": 1.8, "MEDIUM": 1.5, "LOW": 1.2}[label], current * .002)
        move = np.median([abs(x - current) for x in predictions]) if predictions else atr
        move = max(float(move), atr * 1.2)
        sign = 1 if direction == "LONG" else -1
        stop = current - sign * distance
        targets = [current + sign * move * factor for factor in (0.4, 0.7, 1.0)]
        return {"level": label, "score": risk_score, "atr": atr, "volatility": volatility, "allocation_pct": allocation, "leverage": leverage if risk_score < .8 else 1.0, "stop_loss": float(stop), "final_target": float(targets[-1]), "take_profits": [float(x) for x in targets], "reason": "volatility_atr_trend_news_confidence_combination"}

    def predict(self, request: PredictionRequest | dict[str, Any],
                dataframe: pd.DataFrame | None = None) -> dict[str, Any]:
        started = time.perf_counter()
        if isinstance(request, dict):
            request = PredictionRequest(**{k: v for k, v in request.items() if k in PredictionRequest.__dataclass_fields__})
        data = self.load_data(request, dataframe=dataframe)
        df = data.candles
        features, all_names = self._features(df)
        window = min(32, max(8, len(df) // 10))
        technical_names = all_names
        # Exchange volume fields are market microstructure proxies, not audited fundamentals.
        fundamental_available = False
        horizon_results = {str(h): self._fit_horizon(features, technical_names, window, h) for h in (1, 2)}
        valid = [v for v in horizon_results.values() if v.get("status") == "ok"]
        current = float(df.close.iloc[-1])
        predictions = [v["prediction_close"] for v in valid]
        returns = [(x - current) / current for x in predictions]
        technical_score = float(np.clip(np.mean(returns) / max(float(features.volatility.iloc[-1] or .01) * 2, .002), -1, 1)) if returns else 0.0
        indicator = self._indicator_view(features.dropna(subset=all_names))
        candle = self._candle_view(features.dropna(subset=self._pattern_features(features)), window)
        news = self._news_view(request)
        quality = float(np.mean([len(df) >= 80, features[all_names].dropna().shape[0] >= 40, df.open_time.is_monotonic_increasing, not df.duplicated("open_time").any()]))
        model_conf = float(np.mean([v["metrics"]["directional_accuracy"] for v in valid])) if valid else 0.0
        votes = [technical_score, indicator["score"], candle["strength"] * (1 if candle["direction"] == "BULLISH" else -1 if candle["direction"] == "BEARISH" else 0), news["score"]]
        combined_score = float(np.average(votes, weights=[.4, .25, .15, .2]))
        confidence = float(np.clip(.35 * quality + .35 * model_conf + .15 * (1 - abs(news["score"]) * .2) + .15 * min(1, abs(combined_score) + .5), 0, 1))
        direction = "LONG" if combined_score > .08 else "SHORT" if combined_score < -.08 else "NO TRADE"
        if quality < .6 or not valid or confidence < .45:
            direction = "NO TRADE"
        risk = self._risk(df, direction, confidence, news, request.risk_profile, request.capital, predictions)
        output = {
            "symbol": request.symbol, "timeframe": request.timeframe, "market_type": request.market_type,
            "timeframe_registry": "BINANCE_SPOT_KLINE",
            "timeframe_validation": validate_binance_timeframe(request.timeframe),
            "analysis_type": request.analysis_type, "candles_requested": data.requested, "candles_used": int(len(df)),
            "data_source": data.source, "warnings": data.warnings + (["fundamental_data_unavailable"] if not fundamental_available else []),
            "data_quality": {"score": quality, "required_columns": True, "future_leakage_policy": "past-only features; time split; no bfill"},
            "analysis": {
                "technical": {"direction": "BULLISH" if technical_score > .08 else "BEARISH" if technical_score < -.08 else "NEUTRAL", "score": technical_score, "confidence": model_conf},
                "fundamental": {"available": fundamental_available, "direction": "NEUTRAL", "confidence": 0.0, "reason": "OHLCV auxiliary fields are not audited fundamental data"},
                "news": news, "candle_pattern": candle, "key_indicators": indicator,
            },
            "prediction": {f"candle_{h}": {"open": (current if int(h) == 1 else float(horizon_results[str(int(h) - 1)].get("prediction_close", current))), "high": float(max((current if int(h) == 1 else float(horizon_results[str(int(h) - 1)].get("prediction_close", current))), v["prediction_close"]) + risk["atr"] * .5), "low": float(min((current if int(h) == 1 else float(horizon_results[str(int(h) - 1)].get("prediction_close", current))), v["prediction_close"]) - risk["atr"] * .5), "close": float(v["prediction_close"]), "direction": "UP" if v["prediction_close"] > current else "DOWN" if v["prediction_close"] < current else "NEUTRAL", "confidence": float(np.clip(v["metrics"]["directional_accuracy"], 0, 1)), "metrics": {k: x for k, x in v["metrics"].items() if x is not None}, "selected_model": v["selected_model"], "walk_forward": v["candidates"]} for h, v in horizon_results.items() if v.get("status") == "ok"},
            "direction": direction, "confidence": confidence, "risk": risk, "status": "NO_TRADE" if direction == "NO TRADE" else "OK",
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
        }
        if request.output_dir:
            path = Path(request.output_dir)
            path.mkdir(parents=True, exist_ok=True)
            (path / "newpredictor_result.json").write_text(json.dumps(output, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
        return output


def predict(request: PredictionRequest | dict[str, Any]) -> dict[str, Any]:
    return PredictionEngine().predict(request)
