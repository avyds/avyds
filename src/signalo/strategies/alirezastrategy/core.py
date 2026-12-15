from __future__ import annotations

import json
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from signalo.paths import OUTPUTS_DIR, REPO_ROOT, SAMPLE_CRYPTO_CSV
ROOT = REPO_ROOT
from signalo.core.data_pipeline import CandleCrawler, _normalise_ohlcv, safe_slug, unique_path  # noqa: E402
from signalo.core.newsSentiments import MarketNewsAnalyzer  # noqa: E402
from signalo.core.timeframe_registry import next_higher_timeframe, normalize_timeframe, validate_binance_timeframe  # noqa: E402
try:
    from .strategy_rules import (
        atr, build_leg_fibonacci_chart, build_provisional_fibonacci_preview, build_rule_setup, calculate_fibonacci, cfg, closed_candles_only, detect_active_custom_order_block, detect_htf_trend, detect_ltf_leg, golden_fibonacci_band, resample_ohlcv, FIB_RETRACEMENT_LEVELS, GOLDEN_FIB_LEVELS,
        validate_timeframe_relationship, invalidate_setup, manage_trade,
    )
except ImportError:
    from strategy_rules import (
        atr, build_leg_fibonacci_chart, build_provisional_fibonacci_preview, build_rule_setup, calculate_fibonacci, cfg, closed_candles_only, detect_active_custom_order_block, detect_htf_trend, detect_ltf_leg, golden_fibonacci_band, resample_ohlcv, FIB_RETRACEMENT_LEVELS, GOLDEN_FIB_LEVELS,
        validate_timeframe_relationship, invalidate_setup, manage_trade,
    )


@dataclass
class StrategyRequest:
    symbol: str = "BTCUSDT"
    timeframe: str = "1h"
    candle_count: int = 1000
    market_type: str = "crypto"
    raw_csv: str | None = None
    use_ml: bool = True
    use_news: bool = True
    capital: float = 0.0
    value_per_point: float | None = None
    strategy_config: dict[str, Any] | None = None
    pivot_left: int = 3
    pivot_right: int = 3
    higher_timeframe: str | None = None
    chart_path: str | None = None
    forecast_candles: int = 30
    # AlirezaStrategy renders exactly the newest 70 candles (user requirement).
    chart_candles: int = 70
    # Auto-save: candles are fetched from the API, saved as uniquely named CSVs
    # (<SYMBOL>_<TF>_<UTC date_time>.csv) and the final chart/report are saved next to them.
    save_data: bool = True
    save_chart: bool = True
    output_dir: str = str(OUTPUTS_DIR / "alirezastrategy")
    run_id: str | None = None  # optional custom stamp; default is the UTC run date/time
    preset: str = "body"  # body | shadow | relaxed


PRESET_CONFIG: dict[str, dict[str, Any]] = {
    "body": {},
    "shadow": {"leg_price_basis": "wick"},
    "relaxed": {
        "leg_selection_mode": "largest_in_viewport",
        "show_potential_leg_preview": True,
    },
}


def _json_default(obj: Any) -> Any:
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return float(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, np.ndarray):
        return obj.tolist()
    return str(obj)


class StrategyService:
    """Strategy-first analysis. ML and news can fail without stopping the strategy."""

    WINDOWS = (25, 50, 100, 300)
    FIB_LEVELS = (0.382, 0.500, 0.618, 0.786)
    FIB_EXTENSIONS = (1.272, 1.618, 2.000)

    def __init__(self, root: Path | None = None):
        self.root = Path(root or ROOT)
        self.news = MarketNewsAnalyzer(timeout=2)

    def _load(self, request: StrategyRequest) -> tuple[pd.DataFrame, str, list[str]]:
        if not validate_binance_timeframe(request.timeframe)["valid"]:
            raise ValueError("INVALID_TIMEFRAME")
        warnings: list[str] = []
        count = max(1, int(request.candle_count))
        if request.raw_csv:
            path = Path(request.raw_csv)
            if not path.is_absolute():
                path = self.root / path
            raw = _normalise_ohlcv(pd.read_csv(path))
            df = closed_candles_only(raw, request.timeframe)
            excluded = int(df.attrs.get("excluded_unclosed_candles", 0))
            if excluded:
                warnings.append(f"unclosed_ltf_candles_excluded:{excluded}")
            if df.empty:
                raise RuntimeError("no fully closed LTF candles available")
            return df.tail(count).reset_index(drop=True), "local_csv", warnings
        try:
            # Fetch one extra bar so dropping a still-forming exchange candle
            # does not reduce the requested count of closed observations.
            raw = CandleCrawler(timeout=15).get_klines(request.market_type, request.symbol, request.timeframe, count + 1)
            df = closed_candles_only(raw, request.timeframe)
            excluded = int(df.attrs.get("excluded_unclosed_candles", 0))
            if excluded:
                warnings.append(f"unclosed_ltf_candles_excluded:{excluded}")
            if df.empty:
                raise RuntimeError("no fully closed LTF candles available")
            df = df.tail(count).reset_index(drop=True)
            return df, str(df.attrs.get("data_source", "provider")), warnings
        except Exception as exc:
            fallback = SAMPLE_CRYPTO_CSV
            if request.market_type.lower() == "crypto" and fallback.exists():
                warnings.append(f"market_data_fallback:{type(exc).__name__}")
                raw = _normalise_ohlcv(pd.read_csv(fallback))
                df = closed_candles_only(raw, request.timeframe).tail(count).reset_index(drop=True)
                if df.empty:
                    raise RuntimeError("no fully closed LTF candles available in fallback") from exc
                return df, "local_fallback", warnings
            raise RuntimeError(f"market data unavailable: {exc}") from exc

    @staticmethod
    def _stamp(request: StrategyRequest) -> str:
        """UTC date/time stamp that makes every run's files unique."""
        if request.run_id:
            return safe_slug(request.run_id)
        return datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S_%f")[:-3] + "Z"

    def _out_dir(self, request: StrategyRequest) -> Path:
        out = Path(request.output_dir)
        return out if out.is_absolute() else self.root / out

    def _save_candles(self, df: pd.DataFrame, request: StrategyRequest, timeframe: str, stamp: str) -> str:
        """Save candles as <SYMBOL>_<TF>_<stamp>.csv; never overwrites an existing file."""
        path = unique_path(self._out_dir(request), f"{safe_slug(request.symbol)}_{safe_slug(timeframe)}_{stamp}")
        df.to_csv(path, index=False)
        return str(path)

    @staticmethod
    def _higher_timeframe(timeframe: str) -> str:
        """Return the strategy-defined Binance-valid HTF; never infer by arithmetic."""
        return next_higher_timeframe(normalize_timeframe(timeframe))

    def _load_higher_timeframe(self, request: StrategyRequest, primary: pd.DataFrame) -> tuple[pd.DataFrame | None, str, str | None, str]:
        ltf_info = validate_binance_timeframe(request.timeframe)
        if not ltf_info["valid"]:
            raise ValueError("INVALID_TIMEFRAME")
        htf_name = normalize_timeframe(request.higher_timeframe) if request.higher_timeframe else self._higher_timeframe(request.timeframe)
        if not validate_binance_timeframe(htf_name)["valid"]:
            raise ValueError("INVALID_TIMEFRAME")
        if request.raw_csv:
            if request.timeframe.lower() == htf_name.lower():
                return primary.copy(), "same_local_htf_csv", None, htf_name
            try:
                relation = validate_timeframe_relationship(request.timeframe, htf_name)
                if not relation["valid"]:
                    return None, "unavailable", f"invalid_timeframe_relationship:{relation['reason']}", htf_name
                resampled = closed_candles_only(resample_ohlcv(primary, htf_name), htf_name)
                dropped = int(resampled.attrs.get("excluded_unclosed_candles", 0))
                note = f"unclosed_{htf_name}_candles_excluded:{dropped}" if dropped else None
                return resampled, "resampled_from_ltf", note, htf_name
            except Exception as exc:
                return None, "unavailable", f"{htf_name}_resampling_failed:{type(exc).__name__}", htf_name
        try:
            htf_count = max(300, request.candle_count // 2)
            raw = CandleCrawler(timeout=15).get_klines(request.market_type, request.symbol, htf_name, htf_count + 1)
            df = closed_candles_only(raw, htf_name)
            dropped = int(df.attrs.get("excluded_unclosed_candles", 0))
            warning = f"unclosed_{htf_name}_candles_excluded:{dropped}" if dropped else None
            return df.tail(htf_count).reset_index(drop=True), str(df.attrs.get("data_source", "provider")), warning, htf_name
        except Exception as exc:
            return None, "unavailable", f"{htf_name}_fetch_failed:{type(exc).__name__}", htf_name

    # Backward-compatible alias for callers that used the previous fixed-12h helper.
    def _load_12h(self, request: StrategyRequest, primary: pd.DataFrame):
        df, source, warning, _ = self._load_higher_timeframe(request, primary)
        return df, source, warning

    @staticmethod
    def _validate(df: pd.DataFrame) -> list[str]:
        problems: list[str] = []
        required = {"open_time", "open", "high", "low", "close", "volume"}
        missing = required - set(df.columns)
        if missing:
            problems.append(f"missing_columns:{','.join(sorted(missing))}")
        if df.empty:
            return ["no_candles"]
        if not df.open_time.is_monotonic_increasing:
            problems.append("timestamp_not_monotonic")
        if df.open_time.duplicated().any():
            problems.append("duplicate_candles")
        prices = df[["open", "high", "low", "close"]].to_numpy(float)
        if not np.isfinite(prices).all():
            problems.append("non_finite_price")
        if (prices <= 0).any():
            problems.append("non_positive_price")
        if (df.high < df[["open", "close"]].max(axis=1)).any() or (df.low > df[["open", "close"]].min(axis=1)).any():
            problems.append("ohlc_inconsistent")
        return problems

    @staticmethod
    def _atr(df: pd.DataFrame, period: int = 14) -> float:
        close = df.close.astype(float)
        tr = pd.concat([(df.high - df.low).abs(), (df.high - close.shift()).abs(), (df.low - close.shift()).abs()], axis=1).max(axis=1)
        return float(tr.rolling(period).mean().iloc[-1]) if len(df) >= period else float(tr.mean())

    @classmethod
    def _levels(cls, df: pd.DataFrame) -> dict[str, dict[str, float | None]]:
        current = float(df.close.iloc[-1])
        result: dict[str, dict[str, float | None]] = {}
        for window in cls.WINDOWS:
            prior = df.iloc[:-1].tail(window)
            if prior.empty:
                result[str(window)] = {"window_high": None, "window_low": None, "current_price": current, "distance_to_high": None, "distance_to_low": None, "distance_to_high_pct": None, "distance_to_low_pct": None, "range": None, "range_pct": None, "position_in_range": None}
                continue
            high, low = float(prior.high.max()), float(prior.low.min())
            span = high - low
            result[str(window)] = {
                "window_high": high, "window_low": low, "current_price": current,
                "distance_to_high": high - current, "distance_to_low": current - low,
                "distance_to_high_pct": (high - current) / current, "distance_to_low_pct": (current - low) / current,
                "range": span, "range_pct": span / current, "position_in_range": (current - low) / span if span else 0.5,
            }
        return result

    @staticmethod
    def _pivots(df: pd.DataFrame, left: int, right: int) -> dict[str, list[dict[str, Any]]]:
        highs: list[dict[str, Any]] = []
        lows: list[dict[str, Any]] = []
        if len(df) < left + right + 1:
            return {"swing_highs": highs, "swing_lows": lows}
        body_high = df[["open", "close"]].astype(float).max(axis=1)
        body_low = df[["open", "close"]].astype(float).min(axis=1)
        for i in range(left, len(df) - right):
            high = float(body_high.iloc[i]); low = float(body_low.iloc[i])
            if high > float(body_high.iloc[i-left:i].max()) and high >= float(body_high.iloc[i+1:i+right+1].max()):
                highs.append({"index": i, "time": str(df.open_time.iloc[i]), "price": high, "confirmed_at": str(df.open_time.iloc[i+right])})
            if low < float(body_low.iloc[i-left:i].min()) and low <= float(body_low.iloc[i+1:i+right+1].min()):
                lows.append({"index": i, "time": str(df.open_time.iloc[i]), "price": low, "confirmed_at": str(df.open_time.iloc[i+right])})
        return {"swing_highs": highs, "swing_lows": lows}

    @staticmethod
    def _structure(pivots: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
        highs, lows = pivots["swing_highs"], pivots["swing_lows"]
        labels: list[dict[str, Any]] = []
        for values, kind in ((highs, "high"), (lows, "low")):
            for pos, item in enumerate(values):
                if pos == 0:
                    label = "INITIAL"
                else:
                    label = ("HH" if item["price"] > values[pos - 1]["price"] else "LH") if kind == "high" else ("HL" if item["price"] > values[pos - 1]["price"] else "LL")
                labels.append({"kind": kind, "label": label, "price": item["price"], "index": item["index"], "time": item["time"]})
        recent = labels[-8:]
        hh_hl = sum(x["label"] in {"HH", "HL"} for x in recent)
        lh_ll = sum(x["label"] in {"LH", "LL"} for x in recent)
        trend = "UP" if hh_hl >= 2 and hh_hl > lh_ll else "DOWN" if lh_ll >= 2 and lh_ll > hh_hl else "RANGE"
        return {"trend": trend, "labels": recent, "hh_hl_count": hh_hl, "lh_ll_count": lh_ll}

    @classmethod
    def _bos(cls, df: pd.DataFrame, levels: dict, pivots: dict, trend: str, htf_trend: str | None = None) -> dict[str, Any]:
        close = float(df.close.iloc[-1]); prev = float(df.close.iloc[-2]) if len(df) > 1 else close
        candidates: list[dict[str, Any]] = []
        for window, info in levels.items():
            if info["window_high"] is not None and prev <= info["window_high"] < close:
                candidates.append({"side": "LONG", "level": f"{window}C High", "price": info["window_high"]})
            if info["window_low"] is not None and prev >= info["window_low"] > close:
                candidates.append({"side": "SHORT", "level": f"{window}C Low", "price": info["window_low"]})
        if pivots["swing_highs"]:
            sh = pivots["swing_highs"][-1]
            if prev <= sh["price"] < close:
                candidates.append({"side": "LONG", "level": "Swing High", "price": sh["price"]})
        if pivots["swing_lows"]:
            sl = pivots["swing_lows"][-1]
            if prev >= sl["price"] > close:
                candidates.append({"side": "SHORT", "level": "Swing Low", "price": sl["price"]})
        valid = [x for x in candidates if (x["side"] == "LONG" and trend == "UP") or (x["side"] == "SHORT" and trend == "DOWN")]
        htf_allowed = {"UP": "LONG", "DOWN": "SHORT"}.get(htf_trend or "")
        if htf_allowed:
            valid = [x for x in valid if x["side"] == htf_allowed]
        reason = "local_and_htf_trend_aligned_break" if valid and htf_allowed else "trend_aligned_break" if valid else "htf_conflict_or_no_confirmed_break" if htf_allowed else "no_confirmed_trend_aligned_break"
        return {"valid": bool(valid), "side": valid[-1]["side"] if valid else None, "breaks": valid or candidates, "reason": reason, "htf_filter": htf_allowed or "UNAVAILABLE"}

    @classmethod
    def _fib_and_order_block(cls, df, pivots, bos, atr, timeframe):
        """Build Fibonacci only from a confirmed, indexed swing-to-swing LEG.

        Kept as a compatibility helper for older callers. It no longer invents
        a minimum-span anchor from current price or an unrelated lookback extreme.
        """
        side = bos.get("side")
        current = float(df.close.iloc[-1])
        if side not in {"LONG", "SHORT"} or len(df) < 2:
            return {"anchor": None, "levels": [], "extensions": [], "order_block": None, "status": "NO_VALID_LEG"}
        try:
            from .structure_validation import validate_leg_anchors
        except ImportError:
            from structure_validation import validate_leg_anchors
        direction = "BULLISH" if side == "LONG" else "BEARISH"
        leg = detect_ltf_leg(df, direction, lookback=(10, 25))
        anchors = validate_leg_anchors(df, leg)
        if not anchors.get("valid"):
            return {"anchor": None, "levels": [], "extensions": [], "order_block": None,
                    "status": "LEG_BODY_ANCHORS_REJECTED", "leg": leg, "anchor_validation": anchors}

        anchor_a, anchor_b = float(leg["leg_open"]), float(leg["leg_close"])
        span = abs(anchor_b-anchor_a)
        fib = calculate_fibonacci(anchor_a, anchor_b, [x*100.0 for x in cls.FIB_LEVELS], direction=direction)
        entries = [{**item, "status": "RETRACE", "ob_overlap": False} for item in fib]
        sign = 1.0 if direction == "BULLISH" else -1.0
        extensions = [{"level": ratio, "price": float(anchor_b + sign*span*(ratio-1.0)), "kind": "TARGET"}
                      for ratio in cls.FIB_EXTENSIONS]

        ob = None
        for i in range(int(leg["end_index"])-1, int(leg["start_index"])-1, -1):
            body = float(df.close.iloc[i])-float(df.open.iloc[i])
            if (direction == "BULLISH" and body < 0) or (direction == "BEARISH" and body > 0):
                ob = {"side": side, "top": float(df.high.iloc[i]), "bottom": float(df.low.iloc[i]),
                      "time": str(df.open_time.iloc[i]), "index": int(i), "timeframe": timeframe,
                      "strength": float(abs(body)/max(float(atr), 1e-12)), "status": "LEG_ATTACHED"}
                break
        for entry in entries:
            entry["ob_overlap"] = bool(ob and ob["bottom"] <= entry["price"] <= ob["top"])
        return {"anchor": {"side": side, "a": anchor_a, "b": anchor_b, "span": span,
                           "source": "confirmed_swing_body_to_body", "start_index": anchors["start_index"],
                           "end_index": anchors["end_index"], "anchor_basis": "BODY_TO_BODY"},
                "levels": entries, "extensions": extensions, "order_block": ob,
                "status": "VALIDATED_LEG", "leg": leg, "anchor_validation": anchors}

    @staticmethod
    def _strategy_trade(df, levels, structure, bos, fib, atr, ml=None):
        side = bos.get("side")
        if not bos.get("valid") or not fib.get("levels"):
            return {"direction": "NO TRADE", "entries": [], "stop_loss": None, "targets": [], "rr1": None, "rr2": None, "reason": "strategy_setup_not_confirmed"}
        current = float(df.close.iloc[-1]); valid_entries = [x for x in fib["levels"] if x["status"] in {"VALID", "PENDING"}]
        pivots = StrategyService._pivots(df, 3, 3)
        if side == "LONG":
            structural = max([x["price"] for x in pivots["swing_lows"] if x["price"] < current] or [float(levels["300"]["window_low"])])
            sl = structural - atr * 0.65
        else:
            structural = min([x["price"] for x in pivots["swing_highs"] if x["price"] > current] or [float(levels["300"]["window_high"])])
            sl = structural + atr * 0.65
        entries = [{**x, "risk_pct": abs(x["price"] - sl) / max(abs(x["price"]), 1e-12), "quantity": None} for x in valid_entries]
        entry_price = float(np.mean([x["price"] for x in entries])) if entries else current
        sign = 1 if side == "LONG" else -1
        ml = ml or {}
        ml_price = float(ml.get("future_price") or current)
        ml_move = (ml_price - current) * sign
        expected_range = float(ml.get("expected_range") or 0.0)
        ml_support = max(atr * 2.0, expected_range * 0.55, max(0.0, ml_move) * 4.0)
        fib_targets = [float(x["price"]) for x in fib.get("extensions", [])]
        if not fib_targets:
            fib_targets = [current + sign * atr * r for r in (2.0, 3.5, 5.0)]
        # Blend structural Fibonacci extensions with an ML/volatility envelope.
        multipliers = (1.0, 1.55, 2.1)
        targets = []
        for idx, fib_target in enumerate(fib_targets[:3]):
            ml_target = current + sign * ml_support * multipliers[idx]
            blended = 0.70 * fib_target + 0.30 * ml_target
            floor = current + sign * atr * (2.0 + idx * 1.2)
            targets.append(float(max(blended, floor) if sign > 0 else min(blended, floor)))
        # Add only meaningful liquidity levels; nearby levels were the source of the old tiny targets.
        liquidity = sorted((float(x["window_high"]) for x in levels.values() if x["window_high"] is not None and float(x["window_high"]) > current + atr * 1.5), reverse=False) if side == "LONG" else sorted((float(x["window_low"]) for x in levels.values() if x["window_low"] is not None and float(x["window_low"]) < current - atr * 1.5), reverse=True)
        for level in liquidity:
            if side == "LONG" and level > targets[0] and level < targets[-1] * 1.15: targets[0] = level
            if side == "SHORT" and level < targets[0] and level > targets[-1] * 0.85: targets[0] = level
        targets = sorted(set(round(x, 10) for x in targets), reverse=side == "SHORT")[:3]
        risk = entry_price - sl if side == "LONG" else sl - entry_price
        risk = max(abs(risk), atr * 0.1)
        rr1 = ((targets[0] - entry_price) / risk) if side == "LONG" else ((entry_price - targets[0]) / risk)
        rr2 = ((targets[min(1, len(targets)-1)] - entry_price) / risk) if side == "LONG" else ((entry_price - targets[min(1, len(targets)-1)]) / risk)
        return {"direction": side, "entries": entries, "entry_reference": entry_price, "stop_loss": float(sl), "targets": [float(x) for x in targets], "rr1": float(rr1), "rr2": float(rr2), "target_method": "70% Fibonacci extension + 30% ML/volatility envelope + ATR floor", "ml_support_distance": float(ml_support), "reason": "fibonacci_extension_ml_atr_setup"}

    @staticmethod
    def _ml_check(df: pd.DataFrame) -> dict[str, Any]:
        try:
            from sklearn.ensemble import HistGradientBoostingRegressor
        except Exception as exc:
            return {"available": False, "status": "ML UNAVAILABLE", "error": str(exc)}
        if len(df) < 80:
            return {"available": False, "status": "ML UNAVAILABLE", "error": "insufficient_candles"}
        x = pd.DataFrame(index=df.index)
        x["return_1"] = df.close.pct_change()
        x["return_3"] = df.close.pct_change(3)
        x["range"] = (df.high - df.low) / df.close
        x["volume_change"] = df.volume.pct_change()
        x["volatility"] = df.close.pct_change().rolling(20).std()
        x = x.replace([np.inf, -np.inf], np.nan).dropna()
        if len(x) < 50:
            return {"available": False, "status": "ML UNAVAILABLE", "error": "insufficient_clean_samples"}
        y_close = df.close.shift(-1).reindex(x.index).dropna(); common = x.index.intersection(y_close.index)
        x, y_close = x.loc[common], y_close.loc[common]
        split = max(20, int(len(x) * .8))
        if split >= len(x):
            return {"available": False, "status": "ML UNAVAILABLE", "error": "no_holdout"}
        model = HistGradientBoostingRegressor(max_iter=120, max_leaf_nodes=12, learning_rate=.05, random_state=42)
        model.fit(x.iloc[:split], y_close.iloc[:split])
        pred = float(model.predict(x.iloc[[-1]])[0])
        true = y_close.iloc[split:]
        holdout = model.predict(x.iloc[split:])
        direction = float(np.mean(np.sign(true.to_numpy() - df.close.reindex(true.index).to_numpy()) == np.sign(holdout - df.close.reindex(true.index).to_numpy())))
        last = float(df.close.iloc[-1]); vol = float(df.close.pct_change().tail(20).std() or 0)
        return {"available": True, "status": "OK", "future_price": pred, "future_high": pred * (1 + vol), "future_low": pred * (1 - vol), "future_return": (pred - last) / last, "expected_range": 2 * vol * last, "volatility": vol, "confidence": direction, "directional_accuracy": direction}

    @staticmethod
    def _risk(strategy, ml, levels, structure, news, df, capital):
        if strategy["direction"] == "NO TRADE":
            return {"risk_score": 1.0, "risk_level": "VERY_HIGH", "capital_allocation": 0.0, "leverage": 1.0, "reason": "no_strategy_setup"}
        atr = StrategyService._atr(df); price = float(df.close.iloc[-1]); volatility = float(df.close.pct_change().tail(20).std() or 0)
        entry = float(strategy["entry_reference"]); sl = float(strategy["stop_loss"]); stop_distance = abs(entry - sl) / entry
        news_risk = 1 - float(news.get("confidence", 0)) / 100 if news.get("status") != "NEWS UNAVAILABLE" else 1.0
        ml_conf = float(ml.get("confidence", 0)) if ml.get("available") else 0.0
        position_penalty = sum(1 for x in levels.values() if x["position_in_range"] is not None and x["position_in_range"] > .9) / len(levels)
        score = float(np.clip(.25 * min(1, volatility / .03) + .25 * min(1, atr / price / .05) + .2 * min(1, stop_distance / .05) + .15 * news_risk + .1 * (1 - ml_conf) + .05 * position_penalty, 0, 1))
        level = "VERY_HIGH" if score >= .8 else "HIGH" if score >= .6 else "MEDIUM" if score >= .35 else "LOW" if score >= .15 else "VERY_LOW"
        alloc = {"VERY_HIGH": .01, "HIGH": .025, "MEDIUM": .05, "LOW": .075, "VERY_LOW": .10}[level]
        lev = {"VERY_HIGH": 1.0, "HIGH": 2.0, "MEDIUM": 3.0, "LOW": 4.0, "VERY_LOW": 5.0}[level]
        if not capital:
            lev = 1.0
        return {"risk_score": score, "risk_level": level, "capital_allocation": alloc, "leverage": lev, "stop_distance_pct": stop_distance, "atr": atr, "volatility": volatility, "reason": "atr_volatility_stop_trend_news_ml_entry_quality"}

    @staticmethod
    def _verify(strategy, ml):
        if strategy["direction"] == "NO TRADE":
            return {"status": "WARNING", "entry_deviation": None, "sl_deviation": None, "target_deviation": None, "reason": "strategy_has_no_setup"}
        if not ml.get("available"):
            return {"status": "WARNING", "entry_deviation": None, "sl_deviation": None, "target_deviation": None, "reason": "ML UNAVAILABLE"}
        entry = float(strategy["entry_reference"]); target = float(strategy["targets"][0]); pred = float(ml["future_price"])
        entry_dev = abs(pred - entry) / entry; target_dev = abs(pred - target) / target
        status = "CONFIRMED" if entry_dev < .02 and target_dev < .04 else "WARNING" if entry_dev < .05 else "CONFLICT"
        return {"status": status, "entry_deviation": entry_dev, "sl_deviation": None, "target_deviation": target_dev, "strategy_entry": entry, "ml_price": pred, "reason": "price_comparison_only;_ml_does_not_replace_strategy_levels"}

    @staticmethod
    def _project_ohlc(df: pd.DataFrame, report: dict[str, Any], horizon: int) -> pd.DataFrame:
        """Create explicitly labelled projected candles; no projected point is mixed with actual OHLC."""
        horizon = max(1, int(horizon))
        last = float(df.close.iloc[-1])
        atr = max(float(report.get("atr") or 0), last * 0.001)
        side = report.get("movement_direction") if report.get("movement_direction") in {"LONG", "SHORT"} else report.get("direction") if report.get("direction") in {"LONG", "SHORT"} else ("LONG" if report.get("timeframe_trend") == "UP" else "SHORT" if report.get("timeframe_trend") == "DOWN" else "LONG")
        sign = 1 if side == "LONG" else -1
        ml = report.get("ml_prediction") or {}
        # Candidate end-points in priority order; only those on the correct side of the last close are accepted.
        candidates = [ml.get("future_price")] + list(report.get("targets") or [])
        target = next((float(c) for c in candidates if c is not None and (float(c) - last) * sign > 0), last + sign * atr * 2.0)
        closes = np.linspace(last, target, horizon + 1)[1:]
        prev = last
        rows = []
        for i, close in enumerate(closes, 1):
            drift = close - prev
            wiggle = atr * 0.08 * (1 if i % 2 else -1)
            op = prev
            hi = max(op, close) + abs(wiggle) + atr * 0.04
            lo = min(op, close) - abs(wiggle) - atr * 0.04
            rows.append({"x": len(df) - 1 + i, "open": op, "high": hi, "low": lo, "close": close, "step": i})
            prev = close
        return pd.DataFrame(rows)

    @staticmethod
    def _render_chart(df: pd.DataFrame, report: dict[str, Any], path: str | Path, horizon: int = 30, display_candles: int = 70) -> str:
        """Render the newest LEG and its exact body-anchored Fibonacci retracement.

        The viewport is *exactly* ``display_candles`` (70 by default) newest
        candles.  It is never widened: when a LEG anchor is older than the
        viewport, its Fibonacci levels stay clipped to the visible window and a
        note is printed instead of silently changing the chart scale.
        """
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        from matplotlib.patches import Rectangle
        from matplotlib.gridspec import GridSpec

        out = Path(path)
        if not out.is_absolute(): out = ROOT / out
        out.parent.mkdir(parents=True, exist_ok=True)
        source = df.reset_index(drop=True).copy()
        leg = report.get("leg") or {}
        # Fixed viewport: exactly the newest `display_candles` candles.
        display_count = min(int(display_candles), len(source))
        display_start = len(source) - display_count
        actual = source.iloc[display_start:].reset_index(drop=True)
        has_rule_setup = report.get("status") == "READY" and report.get("direction") in {"LONG", "SHORT"} and not report.get("no_leg_found")
        if has_rule_setup:
            forecast = StrategyService._project_ohlc(source, report, horizon).copy()
            forecast["x"] = forecast["x"].astype(float) - display_start
        else:
            # A synthetic directional path on a NO TRADE chart is misleading;
            # keep the future area blank until the rule-based setup is valid.
            forecast = pd.DataFrame(columns=["x", "open", "high", "low", "close", "step"])
        n = len(actual)
        all_hi = list(actual.high.astype(float)) + list(forecast.high.astype(float))
        all_lo = list(actual.low.astype(float)) + list(forecast.low.astype(float))
        chart_ob = report.get("order_block") or {}
        if chart_ob.get("active"):
            all_hi.append(float(chart_ob["top"]))
            all_lo.append(float(chart_ob["bottom"]))
        pad = max((max(all_hi) - min(all_lo)) * 0.08, 1e-9)
        fig = plt.figure(figsize=(21, 11), facecolor="#10141d")
        gs = GridSpec(2, 1, height_ratios=[5.8, 1.4], hspace=0.05, figure=fig)
        ax = fig.add_subplot(gs[0]); box = fig.add_subplot(gs[1])
        for a in (ax, box):
            a.set_facecolor("#10141d")
            for spine in a.spines.values(): spine.set_color("#536174")
        # The user's 70-candle requirement counts actual candle boxes.  Forecast
        # OHLC remains available for the optional arrow/analysis, but projected
        # candle boxes are intentionally not drawn, so the chart contains exactly
        # 70 historical candle boxes rather than 70 + forecast_candles boxes.
        width = 0.64
        for i, row in actual.iterrows():
            o, h, l, close = map(float, (row.open, row.high, row.low, row.close))
            color = "#26d07c" if close >= o else "#ff5c70"
            ax.vlines(i, l, h, color=color, linewidth=0.85, alpha=0.95)
            ax.add_patch(Rectangle((i - width / 2, min(o, close)), width, max(abs(close-o), 1e-12), facecolor=color, edgecolor=color, linewidth=0.55))
        # No projected candle rectangles: exactly 70 candle boxes are rendered.
        # The visible chart is only the requested historical viewport.  Future
        # projections are not counted as candles and are omitted from this
        # compact 70-candle deliverable.
        ax.axvline(n - 0.5, color="#f59e0b", linewidth=1.8)

        anchor_validation = report.get("leg_anchor_validation") or {}
        leg_qualification = report.get("leg_qualification") or {}
        advisory_warnings = list(report.get("advisory_warnings") or [])
        c1, c2 = leg.get("c1") or {}, leg.get("c2") or {}
        c1_global, c2_global = c1.get("index"), c2.get("index")
        # The LEG is drawn whenever it exists and its body anchors are valid -
        # a failed advisory gate must never hide it.
        leg_visible = bool(leg.get("valid") and anchor_validation.get("valid") and c1_global is not None and c2_global is not None)
        leg_clipped = False
        if leg_visible:
            x1, x2 = int(c1_global) - display_start, int(c2_global) - display_start
            leg_clipped = x1 < 0 or x2 >= n
            if x2 < 0 or x1 >= n:
                leg_visible = False
        leg_fully_confirmed = bool(leg_visible and not advisory_warnings and not leg.get("active_current_leg"))
        if leg_visible:
            leg_low, leg_high = float(leg["leg_low"]), float(leg["leg_high"])
            leg_open, leg_close = float(leg["leg_open"]), float(leg["leg_close"])
            draw_x1 = max(0, min(n - 1, x1))
            draw_x2 = max(0, min(n - 1, x2))
            leg_color = "#fb923c" if leg_fully_confirmed else "#94a3b8"
            leg_edge = "#fed7aa" if leg_fully_confirmed else "#64748b"
            ax.add_patch(Rectangle((draw_x1 - 0.45, leg_low), max(draw_x2 - draw_x1 + 0.9, 0.9), max(leg_high - leg_low, 1e-12),
                                   facecolor=leg_color, edgecolor=leg_edge,
                                   linewidth=3.2 if leg_fully_confirmed else 1.8,
                                   linestyle="-" if leg_fully_confirmed else "--",
                                   alpha=0.22 if leg_fully_confirmed else 0.12, zorder=5))
            ax.plot([draw_x1, draw_x2], [leg_open, leg_close], color=leg_color,
                    linewidth=4.0 if leg_fully_confirmed else 2.2,
                    marker="o", markersize=8 if leg_fully_confirmed else 5,
                    linestyle="-" if leg_fully_confirmed else "--", zorder=7)
            start_label = leg.get("start_label", "LEG START")
            end_label = leg.get("end_label", "LEG END")
            chart_fib = report.get("fibonacci_for_chart") or {}
            has_chart_fib = bool(chart_fib.get("levels"))
            if has_chart_fib:
                start_label += " · Fib 100%"
                end_label += " · Fib 0%"
            rising_leg = leg_close >= leg_open
            if has_chart_fib:
                start_y = leg_open - pad * 0.12 if rising_leg else leg_open + pad * 0.12
                end_y = leg_close - pad * 0.20 if rising_leg else leg_close + pad * 0.20
                end_va = "top" if rising_leg else "bottom"
            else:
                start_y = leg_open - pad * 0.035 if rising_leg else leg_open + pad * 0.035
                end_y = leg_close + pad * 0.035 if rising_leg else leg_close - pad * 0.035
                end_va = "bottom" if rising_leg else "top"
            label_color = "#fed7aa" if leg_fully_confirmed else "#cbd5e1"
            if not leg_clipped:
                ax.text(draw_x1, start_y, f"{start_label}\n{leg_open:.6g}", color=label_color, fontsize=8, ha="center", va="top" if rising_leg else "bottom", weight="bold", zorder=8)
            else:
                ax.text(0.2, start_y, f"LEG ORIGIN BEFORE VIEWPORT ({start_label})\n{leg_open:.6g}", color="#cbd5e1", fontsize=8, ha="left", va="top" if rising_leg else "bottom", weight="bold", zorder=8)
            ax.text(draw_x2, end_y, f"{end_label}\n{leg_close:.6g}", color=label_color, fontsize=8, ha="center", va=end_va, weight="bold", zorder=8)

        # Fibonacci levels are always drawn for the selected LEG.  When an
        # anchor is older than the fixed viewport the horizontal levels simply
        # span the whole visible window instead of widening the chart.
        fib = report.get("fibonacci_for_chart") or report.get("fibonacci") or {}
        fib_anchor = fib.get("anchor") or {}
        fib_start_global = fib_anchor.get("start_index", c1_global)
        fib_end_global = fib_anchor.get("end_index", c2_global)
        fib_x0 = int(fib_start_global) - display_start if fib_start_global is not None else None
        fib_xend = int(fib_end_global) - display_start if fib_end_global is not None else None
        fib_xright = n - 1 if horizon <= 0 else n + horizon
        golden = None
        if leg_visible and fib.get("levels"):
            colors = {0.0: "#cbd5e1", 23.6: "#a7f3d0", 38.2: "#86efac",
                      50.0: "#4ade80", 61.8: "#34d399", 78.6: "#22c55e", 100.0: "#cbd5e1"}
            seg_left = 0.0 if (fib_x0 is None or fib_x0 < 0) else float(fib_x0)
            seg_right = float(n - 1) if (fib_xend is None or fib_xend > n - 1) else float(fib_xend)
            if seg_right <= seg_left:
                seg_left, seg_right = 0.0, float(n - 1)
            for item in fib.get("levels", []):
                price = item.get("price")
                if price is None:
                    continue
                ratio = float(item.get("level", 0))
                color = colors.get(round(ratio, 1), "#86efac")
                ax.plot([seg_left, seg_right], [float(price), float(price)], color=color, linewidth=5.0, alpha=0.20, zorder=8)
                ax.plot([seg_left, seg_right], [float(price), float(price)], color=color, linewidth=2.2, alpha=0.95, zorder=9)
                if fib_xright > seg_right:
                    ax.plot([seg_right, fib_xright], [float(price), float(price)], color=color, linewidth=1.6, alpha=0.7, linestyle="--", zorder=8)
                ax.text(fib_xright + 0.7, float(price), f"Fib {ratio:.1f}% = {float(price):.6g}", color="#d1fae5", fontsize=8.2, va="center", weight="bold", zorder=10)
            golden = golden_fibonacci_band(fib.get("levels"))
            if golden:
                ax.add_patch(Rectangle((seg_left, float(golden["low"])), max(fib_xright - seg_left, 1.0),
                                       max(float(golden["high"]) - float(golden["low"]), 1e-12),
                                       facecolor="#7dd3fc", edgecolor="#38bdf8", linewidth=1.6,
                                       linestyle="--", alpha=0.5, zorder=6))
                ax.text(fib_xright - 0.4, float(golden["high"]), "GOLDEN FIB ZONE 61.8%-78.6% (opacity 50%)",
                        color="#e0f2fe", fontsize=8.4, ha="right", va="bottom", weight="bold",
                        bbox={"facecolor": "#0c4a6e", "edgecolor": "#38bdf8", "boxstyle": "round,pad=0.3", "alpha": 0.85}, zorder=11)

        # Advisory warning badge (top-left corner): the chart is complete even
        # when a non-blocking gate is not satisfied.
        if leg_visible and advisory_warnings:
            badge = "ADVISORY · FINAL CONFIRMATION NOT OBTAINED: " + ", ".join(w.replace("_", " ") for w in advisory_warnings)
            ax.text(0.012, 0.985, badge, transform=ax.transAxes, color="#fde68a", fontsize=8.6,
                    va="top", ha="left", zorder=15,
                    bbox={"facecolor": "#78350f", "edgecolor": "#fbbf24", "boxstyle": "round,pad=0.4", "alpha": 0.95})
        elif leg_visible and not leg_fully_confirmed:
            ax.text(0.012, 0.985, "ADVISORY · FINAL CONFIRMATION NOT OBTAINED", transform=ax.transAxes,
                    color="#fde68a", fontsize=8.6, va="top", ha="left", zorder=15,
                    bbox={"facecolor": "#78350f", "edgecolor": "#fbbf24", "boxstyle": "round,pad=0.4", "alpha": 0.95})

        # AlirezaStrategy is intentionally a single-LEG chart.  A potential
        # unconfirmed swing is context for a NO-LEG result only; it must never be
        # drawn beside the selected confirmed LEG, otherwise the chart appears
        # to contain two strategy legs.
        potential = None if leg.get("valid") else ((report.get("leg_search") or {}).get("potential_leg") or leg.get("potential_leg"))
        provisional_fib = report.get("fibonacci_preview")
        if potential:
            try:
                p0, p1 = int(potential["start_index"]) - display_start, int(potential["end_index"]) - display_start
                y0, y1 = float(potential["start_price"]), float(potential["end_price"])
                if 0 <= p0 < n and 0 <= p1 < n and p1 > p0:
                    low, high = sorted((y0, y1))
                    ax.add_patch(Rectangle((p0 - 0.42, low), p1 - p0 + 0.84,
                                           max(high - low, pad * 0.002), facecolor="#f59e0b",
                                           edgecolor="#fbbf24", linewidth=1.5, linestyle=":",
                                           alpha=0.10, zorder=5))
                    ax.plot([p0, p1], [y0, y1], color="#fbbf24", linewidth=2.0,
                            marker="o", markersize=5, linestyle=":", zorder=7)
                    ax.annotate(f"POTENTIAL LEG · {potential.get('confirmation_bars_remaining', '?')} confirmation bar(s) remaining",
                                (p1, y1), xytext=(5, -12), textcoords="offset points",
                                color="#fcd34d", fontsize=8, ha="left", zorder=8)
                    if provisional_fib:
                        fib_colors = {0.0: "#fef3c7", 23.6: "#fde68a", 38.2: "#fcd34d", 50.0: "#fbbf24",
                                      61.8: "#f59e0b", 78.6: "#fb923c", 100.0: "#fed7aa"}
                        fib_xright2 = n - 1 if horizon <= 0 else n + horizon
                        for item in provisional_fib["levels"]:
                            ratio, price = float(item["level"]), float(item["price"])
                            color = fib_colors.get(round(ratio, 1), "#fbbf24")
                            ax.plot([p0, p1], [price, price], color=color, linewidth=1.35,
                                    linestyle=":", alpha=0.95, zorder=8)
                            if fib_xright2 > p1:
                                ax.plot([p1, fib_xright2], [price, price], color=color, linewidth=1.15,
                                        linestyle="--", alpha=0.7, zorder=7)
                            ax.text(fib_xright2 + 0.7, price,
                                    f"PROV Fib {ratio:g}% = {price:.6g}", color=color,
                                    fontsize=7.8, va="center", weight="bold", zorder=9)
                    remaining = int(potential.get("confirmation_bars_remaining") or 0)
                    ax.text(0.015, 0.905,
                            f"PROVISIONAL LEG + FIB PREVIEW · {remaining} CLOSED BAR(S) TO CONFIRM · NO TRADE/ENTRY",
                            transform=ax.transAxes, color="#fde68a", fontsize=8.5, va="top", ha="left",
                            bbox={"facecolor": "#78350f", "edgecolor": "#fbbf24", "boxstyle": "round,pad=0.4", "alpha": 0.96},
                            zorder=14)
            except (KeyError, TypeError, ValueError):
                pass

        hist_n = min(60, n)
        hist_x = np.arange(n - hist_n, n, dtype=float)
        hist_y = actual.close.astype(float).to_numpy()[-hist_n:]
        if len(hist_y) >= 2:
            hist_slope, hist_intercept = np.polyfit(hist_x, hist_y, 1)
            hist_center = hist_slope * hist_x + hist_intercept
            hist_spread = max(float(np.std(hist_y - hist_center) * 1.8), float(report.get("atr") or 0) * 0.55, 1e-9)
            ax.plot(hist_x, hist_center, color="#f59e0b", linewidth=1.5, alpha=0.8)
            ax.plot(hist_x, hist_center + hist_spread, color="#fbbf24", linewidth=0.9, linestyle="--", alpha=0.7)
            ax.plot(hist_x, hist_center - hist_spread, color="#fbbf24", linewidth=0.9, linestyle="--", alpha=0.7)
            ax.fill_between(hist_x, hist_center - hist_spread, hist_center + hist_spread, color="#f59e0b", alpha=0.05)
            ax.text(hist_x[0], hist_center[0] + hist_spread, "MOVEMENT CHANNEL (LAST 60)", color="#fbbf24", fontsize=8, va="bottom")

        # Subtle HTF trend direction arrow from the current (last closed) price.
        # Placed slightly to the right of the last candle so it is not buried
        # inside the candle body/wick; thin and short so Fibonacci and the
        # movement channel stay readable.
        raw_htf = str(
            report.get("htf_direction")
            or (report.get("htf_context") or {}).get("direction")
            or report.get("leg_direction")
            or report.get("direction")
            or report.get("trend")
            or ""
        ).upper()
        if raw_htf in {"LONG", "UP"}:
            htf_dir = "BULLISH"
        elif raw_htf in {"SHORT", "DOWN"}:
            htf_dir = "BEARISH"
        elif raw_htf in {"BULLISH", "BEARISH"}:
            htf_dir = raw_htf
        else:
            htf_dir = ""
        if htf_dir in {"BULLISH", "BEARISH"} and n >= 1:
            # x slightly past the last candle box so the arrow is clearly visible
            last_x = float(n - 1) + 0.55
            last_y = float(actual.close.iloc[-1])
            price_span = max(
                float(max(all_hi) - min(all_lo)) if all_hi and all_lo else 0.0,
                float(report.get("atr") or 0) * 2.0,
                1e-9,
            )
            arrow_len = price_span * 0.07
            arrow_color = "#4ade80" if htf_dir == "BULLISH" else "#f87171"
            tip_y = last_y + arrow_len if htf_dir == "BULLISH" else last_y - arrow_len
            ax.annotate(
                "",
                xy=(last_x, tip_y),
                xytext=(last_x, last_y),
                arrowprops={
                    "arrowstyle": "-|>",
                    "color": arrow_color,
                    "lw": 1.5,
                    "mutation_scale": 12,
                    "shrinkA": 0,
                    "shrinkB": 0,
                },
                zorder=12,
            )
            # Keep the arrow tip inside the final y-limits
            all_hi.append(tip_y)
            all_lo.append(tip_y)

        y = forecast.close.to_numpy(float); x = forecast.x.to_numpy(float)
        if has_rule_setup and len(y) >= 2:
            ax.annotate("", xy=(x[-1], y[-1]), xytext=(x[0], y[0]), arrowprops={"arrowstyle": "-|>", "color": "#bfdbfe", "lw": 1.15, "shrinkA": 0, "shrinkB": 0})
        plot_targets = list(report.get("targets") or []); target_label = "TP"
        if not plot_targets and (report.get("context_fibonacci") or {}).get("extensions"):
            plot_targets = [x["price"] for x in report["context_fibonacci"]["extensions"]]; target_label = "Fib Context"
        for target in plot_targets:
            ax.plot([n, n + horizon], [target, target], color="#e5e7eb", linewidth=1.2, linestyle=":")
            ax.text(n + horizon + 0.7, target, f"{target_label} {float(target):.6g}", color="#f3f4f6", fontsize=8, va="center")
        ob = report.get("order_block")
        if ob:
            ob_index = int(ob.get("index", len(source) - 1)) - display_start
            if ob_index <= n and (ob_index >= -5 or ob.get("active")):
                left = max(-0.5, ob_index - 5); right = n + horizon
                ax.add_patch(Rectangle((left - 0.5, float(ob["bottom"])), max(1.0, right - left + 0.5), float(ob["top"] - ob["bottom"]), facecolor="#ef4444", edgecolor="#f87171", alpha=0.18, linewidth=1.3))
                ob_label = "CUSTOM OB / LTF SPINNING TOP"
                if report.get("no_leg_found"): ob_label += " (NO VALID LEG)"
                elif ob.get("matches_selected_leg") is False: ob_label += " (UNATTACHED)"
                if ob.get("active"):
                    age = max(0, len(source) - 1 - int(ob.get("index", len(source)-1)))
                    ob_label += f" · ACTIVE · {age} bars ago"
                ax.text(left, float(ob["top"]) + pad * 0.16, ob_label, color="#fca5a5", fontsize=8, va="bottom")
        if report.get("no_leg_found"):
            scan = report.get("leg_search") or {}
            potential2 = scan.get("potential_leg")
            if potential2:
                remaining = int(potential2.get("confirmation_bars_remaining") or 0)
                potential_label = str(potential2.get("end_label") or "POTENTIAL SWING")
                potential_price = float(potential2.get("end_price") or 0)
                candle_word = "candle" if remaining == 1 else "candles"
                state_text = "POTENTIAL LEG"
                detail_text = f"{potential_label} {potential_price:.6g} | wait {remaining} more closed {candle_word}"
                text_x, text_align = 0.68, "left"
            else:
                state_text = "NO LEG FOUND"
                detail_text = (f"No move between a price floor and a price ceiling | {scan.get('pivot_left', 2)} left + "
                               f"{scan.get('pivot_right', 2)} right closed bars | all available closed candles scanned")
                text_x, text_align = 0.5, "center"
            ax.text(text_x, 0.86, state_text, transform=ax.transAxes, ha=text_align, va="center", color="#fecaca", fontsize=13 if potential2 else 17, weight="bold", bbox={"facecolor": "#7f1d1d", "edgecolor": "#f87171", "boxstyle": "round,pad=0.45", "alpha": 0.96})
            ax.text(text_x if potential2 else 0.5, 0.81 if potential2 else 0.78, detail_text, transform=ax.transAxes, ha=text_align, va="center", color="#fee2e2", fontsize=8.5 if potential2 else 9)

        layer_prices = [float(v["price"]) for v in fib.get("levels", []) if v.get("price") is not None] + [float(v) for v in plot_targets if v is not None]
        if layer_prices:
            all_hi.extend(layer_prices); all_lo.extend(layer_prices)
        pad = max((max(all_hi) - min(all_lo)) * 0.08, 1e-9)
        ax.set_xlim(-1, n + 1 if horizon <= 0 else n + horizon + 14); ax.set_ylim(min(all_lo) - pad, max(all_hi) + pad)
        ax.grid(True, color="#334155", alpha=0.35); ax.tick_params(colors="#cbd5e1")
        ax.set_title(f"{report.get('symbol')}/{report.get('timeframe')} | exactly last {n} of {len(source)} LTF bars | HTF {report.get('higher_timeframe')} {report.get('trend')}", color="white", loc="right", fontsize=12, weight="bold")
        ax.set_ylabel("Price", color="#cbd5e1")
        primary_contact = leg_qualification.get("primary_contact") or {}
        potential_leg = (report.get("leg_search") or {}).get("potential_leg") or leg.get("potential_leg")
        newer_potential = bool(potential_leg and int(potential_leg.get("end_index", -1)) > int(leg.get("end_index", -1)))
        if leg.get("valid"):
            leg_arrow = "PRICE CEILING→PRICE FLOOR" if (leg.get("direction") == "BEARISH") else "PRICE FLOOR→PRICE CEILING"
            span = f"{float(leg['leg_open']):.6g}→{float(leg['leg_close']):.6g}"
            sel_rule = str(leg.get("selection_pool_rule") or leg.get("selection_priority") or "")
            if "LARGEST" in sel_rule or "VIEWPORT" in sel_rule:
                leg_tag = "LARGEST LEG IN VIEWPORT"
            elif "FIVE_NEWEST" in sel_rule:
                leg_tag = "LONGEST OF FIVE NEWEST LEGS"
            else:
                leg_tag = "NEWEST LEG"
            if leg_qualification.get("qualifies"):
                contact_name = str(primary_contact.get("reference_type", "MARKET_REFERENCE")).replace("_", " ")
                contact_event = str(primary_contact.get("event", "TOUCHED")).replace("_", " ")
                leg_line = f"{leg_tag} ({leg_arrow}) · {contact_name} {contact_event} | {span} | {len(leg_qualification.get('contacts') or [])} contact(s)"
            else:
                leg_line = f"{leg_tag} ({leg_arrow}) · ADVISORY: no prior S/R, channel, OB or price-extreme contact | {span}"
        elif potential_leg:
            remaining = int(potential_leg.get("confirmation_bars_remaining") or 0)
            candle_word = "candle" if remaining == 1 else "candles"
            leg_line = f"POTENTIAL LEG {potential_leg.get('start_label')}→{potential_leg.get('end_label')} | waiting {remaining} closed {candle_word}; not yet a confirmed extreme"
        else:
            leg_line = "LEG: NO MOVE BETWEEN A PRICE FLOOR AND A PRICE CEILING IN THE AVAILABLE CANDLES"
        if newer_potential:
            leg_line += " · a newer unconfirmed swing exists"
        fib_values = ", ".join(f"{float(item.get('level')):.1f}%={float(item.get('price')):.6g}" for item in fib.get("levels", []) if item.get("price") is not None)
        if fib_values:
            golden_text = (f" | GOLDEN ZONE {float(golden['low']):.6g}-{float(golden['high']):.6g}" if golden else "")
            fib_line = "Fib (0% at LEG end, 100% at LEG start): " + fib_values + golden_text
        elif provisional_fib:
            preview_values = ", ".join(f"{float(item['level']):g}%={float(item['price']):.6g}" for item in provisional_fib["levels"])
            fib_line = f"PROVISIONAL FIB PREVIEW ONLY (not trade/entry levels): {preview_values}"
        else:
            fib_line = "Fib retracement: N/A"
        summary = [
            f"Direction: {report.get('direction')}   HTF: {report.get('trend')}   Setup: {report.get('setup_state')}",
            leg_line,
            fib_line,
            f"Stop Loss: {report.get('stop_loss') if report.get('stop_loss') is not None else 'N/A'}   Risk: {report.get('risk_level')}   Leverage: {report.get('leverage')}x | Viewport: exactly last {n}/{len(source)} candles; analysis uses the full dataset."
        ]
        if advisory_warnings:
            summary.append("Advisory warnings (non-blocking): " + ", ".join(w.replace("_", " ") for w in advisory_warnings))
        box.axis("off")
        box.text(0.015, 0.92, "\n".join(summary), color="#f8fafc", fontsize=10.5, va="top", family="DejaVu Sans", bbox={"facecolor": "#1f2937", "edgecolor": "#64748b", "boxstyle": "round,pad=0.65", "alpha": 0.95})
        fig.savefig(out, dpi=150, bbox_inches="tight", facecolor=fig.get_facecolor()); plt.close(fig)
        return str(out)

    @staticmethod
    def _sanity(df, levels, strategy, risk) -> dict[str, Any]:
        errors = StrategyService._validate(df)
        if strategy["direction"] == "LONG" and strategy["stop_loss"] is not None:
            if strategy["stop_loss"] >= strategy["entry_reference"]: errors.append("long_stop_wrong_side")
            if any(x <= strategy["entry_reference"] for x in strategy["targets"]): errors.append("long_target_wrong_side")
        if strategy["direction"] == "SHORT" and strategy["stop_loss"] is not None:
            if strategy["stop_loss"] <= strategy["entry_reference"]: errors.append("short_stop_wrong_side")
            if any(x >= strategy["entry_reference"] for x in strategy["targets"]): errors.append("short_target_wrong_side")
        for key, item in levels.items():
            if item["window_high"] is not None and item["window_low"] is not None and item["window_high"] < item["window_low"]: errors.append(f"window_{key}_inconsistent")
        return {"passed": not errors, "errors": errors}

    def analyze(self, request: StrategyRequest | dict[str, Any]) -> dict[str, Any]:
        """Run the rule-based HTF-context/LTF-setup strategy.

        The older structural/ML helpers remain available for compatibility, but
        this entry point now uses the specification's source of truth:
        HTF -> direction, LTF -> two-candle LEG, Junction -> spinning-top OB,
        then Fib/entries/risk/order lifecycle.
        """
        started = time.perf_counter()
        if isinstance(request, dict):
            request = StrategyRequest(**{k: v for k, v in request.items() if k in StrategyRequest.__dataclass_fields__})
        preset = str(request.preset or "body").lower()
        if preset not in PRESET_CONFIG:
            raise ValueError(f"UNKNOWN_ALIREZA_PRESET:{preset}")
        request.strategy_config = {**PRESET_CONFIG[preset], **(request.strategy_config or {})}
        if not 15 <= int(request.chart_candles) <= 300:
            raise ValueError("AlirezaStrategy chart_candles must be between 15 and 300")
        df, source, warnings = self._load(request)
        htf, htf_source, htf_warning, htf_name = self._load_higher_timeframe(request, df)
        if htf_warning: warnings.append(htf_warning)
        stamp = self._stamp(request)
        saved: dict[str, str | None] = {"candles_csv": None, "higher_timeframe_csv": None, "chart": None, "report_json": None}
        if source == "local_fallback": warnings.append("local_fallback_data_is_not_specific_to_requested_symbol")
        if request.save_data and not request.raw_csv and source != "local_fallback":
            try:
                saved["candles_csv"] = self._save_candles(df, request, request.timeframe, stamp)
                if htf is not None and htf_source not in {"unavailable", "same_local_htf_csv"}:
                    saved["higher_timeframe_csv"] = self._save_candles(htf, request, htf_name, stamp)
            except Exception as exc:
                warnings.append(f"csv_save_failed:{type(exc).__name__}")

        relation = validate_timeframe_relationship(request.timeframe, htf_name, request.strategy_config)
        setup: dict[str, Any]
        if not relation["valid"]:
            setup = {"valid": False, "setup_state": "INVALID_TIMEFRAME_RELATIONSHIP", "timeframe_validation": relation}
        elif htf is None:
            setup = {"valid": False, "setup_state": "INVALID", "timeframe_validation": relation, "reason": "missing_htf_data"}
        elif len(df) < 2 or len(htf) < 9:
            setup = {"valid": False, "setup_state": "INVALID", "timeframe_validation": relation, "reason": "insufficient_ltf_or_htf_data"}
        else:
            setup = build_rule_setup(df, request.symbol, htf_name, request.timeframe, htf, request.strategy_config, request.capital or None, request.value_per_point)

        current = float(df.close.iloc[-1]) if len(df) else None
        if setup.get("valid"):
            setup = invalidate_setup(setup, current)
        htf_context = setup.get("htf_context") or (detect_htf_trend(htf) if htf is not None and len(htf) else {"trend": "UNKNOWN", "direction": "UNAVAILABLE"})
        leg = setup.get("leg") or {}
        fib_items = setup.get("fibonacci") or []
        anchor_validation = setup.get("leg_anchor_validation") or {}
        fib_context = setup.get("fibonacci_context") or {}
        # The newest floor↔ceiling LEG (that still contains
        # the latest closed price) is the basis; detector consensus is advisory.
        fib = {"anchor": ({"a": leg.get("leg_open"), "b": leg.get("leg_close"),
                            "side": leg.get("direction"), "anchor_basis": "BODY_TO_BODY",
                            "start_index": leg.get("start_index"), "end_index": leg.get("end_index")}
                           if leg and setup.get("valid") and anchor_validation.get("valid") else None),
               "status": "VALIDATED" if fib_items and setup.get("valid") else "BLOCKED",
               "levels": fib_items if setup.get("valid") else [],
               "extensions": []}
        custom_ob = setup.get("custom_ob")
        display_ob = detect_active_custom_order_block(df, request.strategy_config, lookback=len(df))
        order_block = None
        if display_ob:
            same_strategy_ob = bool(custom_ob and int(custom_ob.get("index", -1)) == int(display_ob.get("index", -2)))
            order_block = {
                "type": display_ob.get("type"), "label": display_ob.get("label"),
                "index": display_ob.get("index"), "time": display_ob.get("timestamp"),
                "bottom": display_ob.get("low"), "top": display_ob.get("high"),
                "side": display_ob.get("direction"),
                "matches_selected_leg": custom_ob.get("matches_selected_leg") if same_strategy_ob else False,
                "active": True, "state": "ACTIVE", "invalidated": False,
                "search_window": display_ob.get("search_window", len(df)),
                "age_bars": max(0, len(df)-1-int(display_ob.get("index", len(df)-1))),
                "associated_leg_indices": display_ob.get("associated_leg_indices"),
            }
        trade_management = {"state": setup.get("setup_state", "INVALID"), "action": "WAIT", "average_entry": None, "R": None}
        fib_chart = {}
        fib_for_chart = {}
        # Chart Fibonacci follows the selected LEG direction (HTF or channel).
        leg_dir = leg.get("direction")
        if (setup.get("valid") and fib["levels"] and anchor_validation.get("valid")
                and leg_dir in {"BULLISH", "BEARISH"}):
            fib_chart = build_leg_fibonacci_chart(leg, leg_dir)
            fib_for_chart = {
                **fib,
                "direction": fib_chart["direction"],
                "level_orientation": fib_chart["level_orientation"],
                "anchor": {**(fib.get("anchor") or {}), **fib_chart["anchor"]},
                "levels": fib_chart["levels"],
            }
        ml = self._ml_check(df) if request.use_ml and len(df) >= 80 else {"available": False, "status": "ML DISABLED OR INSUFFICIENT_DATA"}
        rule_direction = "LONG" if setup.get("valid") and leg.get("direction") == "BULLISH" else "SHORT" if setup.get("valid") and leg.get("direction") == "BEARISH" else "NO TRADE"
        ml_direction = "LONG" if float(ml.get("future_return") or 0) > 0 else "SHORT" if float(ml.get("future_return") or 0) < 0 else "NEUTRAL"
        ml_check = {"status": "CONFIRMATION_ONLY", "rule_direction": rule_direction, "ml_direction": ml_direction, "agrees": ml_direction in {"NEUTRAL", rule_direction}, "ml_result": ml}
        status = "READY" if setup.get("valid") and setup.get("setup_state") == "VALIDATED" else "NO TRADE"
        validation = [] if setup.get("valid") else [setup.get("reason") or setup.get("setup_state", "invalid_setup")]
        no_leg_found = bool(setup.get("no_leg_found") or leg.get("status_label") == "NO LEG FOUND")
        strategy_config = request.strategy_config or {}
        leg_search = {
            "requested_windows": [], "windows_tried": [], "scan_lookback": leg.get("scan_lookback"),
            "found": bool(leg.get("valid")),
            "leg_definition": "newest_move_between_a_confirmed_price_floor_and_a_confirmed_price_ceiling",
            "candle_count_limit_removed": True,
            "search_scope": leg.get("search_scope", "ALL_AVAILABLE_CLOSED_CANDLES"),
            "scan_direction": "NEWEST_CANDLE_BACKWARDS_STOP_AT_FIRST_MATCH",
            "selection_priority": leg.get("selection_priority", "NEWEST_FLOOR_TO_CEILING_LEG_CONTAINING_LATEST_CLOSED_PRICE"),
            "endpoint_confirmation": "pivot_left_and_right_closed_candles",
            "pivot_left": leg.get("pivot_left", strategy_config.get("leg_pivot_left", 2)),
            "pivot_right": leg.get("pivot_right", strategy_config.get("leg_pivot_right", 2)),
            "pivot_lookback": leg.get("pivot_lookback"),
            "price_ceiling_count": leg.get("price_ceiling_count"),
            "price_floor_count": leg.get("price_floor_count"),
            "order_block_window": 50,
            "min_atr_mult": leg.get("min_atr_mult", strategy_config.get("leg_min_atr_mult", 0.0)),
            "min_directionality_ratio": leg.get("min_directionality_ratio", strategy_config.get("leg_min_directionality_ratio", 0.0)),
            "directionality_ratio": leg.get("directionality_ratio"),
            "potential_leg": leg.get("potential_leg"),
            "checked_endpoints": leg.get("checked_endpoints", 0),
            "confirmed_endpoint_candidates": leg.get("confirmed_endpoint_candidates", 0),
            "rejected_not_between_floor_and_ceiling": leg.get("rejected_not_between_floor_and_ceiling", 0),
            "rejected_directionality_candidates": leg.get("rejected_directionality_candidates", 0),
            "rejected_small_candidates": leg.get("rejected_small_candidates", 0),
        }
        advisory_warnings = list(setup.get("advisory_warnings") or [])
        golden_zone = golden_fibonacci_band((report_fib_levels := (fib_for_chart or fib).get("levels", [])))
        # No leg => nothing is drawn.  A "potential" leg / provisional Fibonacci
        # is only shown when explicitly enabled; it never counts as a leg.
        show_preview = bool((request.strategy_config or {}).get("show_potential_leg_preview", False))
        fibonacci_preview = build_provisional_fibonacci_preview(leg.get("potential_leg")) if show_preview else None
        if not show_preview:
            leg_search["potential_leg"] = None
            if leg.get("potential_leg"):
                leg = {**leg, "potential_leg_audit": leg["potential_leg"], "potential_leg": None}
        report = {
            "symbol": request.symbol, "timeframe": request.timeframe, "ltf": request.timeframe,
            "higher_timeframe": htf_name, "htf": htf_name, "higher_timeframe_source": htf_source,
            "timeframe_registry": "BINANCE_SPOT_KLINE",
            "ltf_validation": validate_binance_timeframe(request.timeframe),
            "htf_validation": validate_binance_timeframe(htf_name),
            "htf_selection_reason": "strategy_defined_mapping_from_binance_registry",
            "candles_used": len(df), "candles_projected": 0, "data_source": source, "warnings": warnings,
            "htf_context": htf_context, "trend": htf_context.get("trend", "UNKNOWN"), "htf_trend": htf_context.get("trend", "UNKNOWN"),
            "htf_direction": htf_context.get("direction", "UNAVAILABLE"), "timeframe_validation": relation,
            "leg": leg, "secondary_leg": setup.get("secondary_leg"), "leg_reconciliation": setup.get("leg_reconciliation", {}),
            "leg_anchor_validation": anchor_validation, "leg_qualification": setup.get("leg_qualification") or {"qualifies": False, "status": "BLOCKED", "reason": "NO_QUALIFICATION_RESULT", "contacts": []}, "fibonacci_context": fib_context,
            "leg_confidence": float((setup.get("leg_reconciliation") or {}).get("confidence", 0.0) or 0.0),
            "leg_detector_source": "existing_detect_ltf_leg",
            "leg_direction": leg.get("direction", "UNAVAILABLE"), "leg_search": leg_search, "no_leg_found": no_leg_found, "c1": leg.get("c1"), "c2": leg.get("c2"),
            "junction": setup.get("junction"), "spinning_top": custom_ob, "custom_ob": custom_ob,
            "active_order_block": display_ob, "order_block": order_block,
            "custom_ob_status": setup.get("custom_ob_status", "NOT_FOUND_IN_LAST_50_LTF_CANDLES"),
            "fibonacci": fib, "fibonacci_for_chart": fib_for_chart, "fibonacci_chart": fib_chart,
            "fibonacci_preview": fibonacci_preview,
            "golden_fib_levels": list(GOLDEN_FIB_LEVELS), "golden_fib_zone": golden_zone,
            "advisory_warnings": advisory_warnings,
            "chart_candles_rendered": min(int(request.chart_candles), len(df)),
            "entries": setup.get("entries", []),
            "entry_risk_total": setup.get("entry_risk_total", 0.0), "stop_loss": setup.get("stop_loss"),
            "orders": setup.get("orders", []), "setup_id": setup.get("setup_id"), "setup_state": setup.get("setup_state", "INVALID"),
            "lifecycle": setup.get("lifecycle", ["DETECTED", "INVALIDATED", "CANCELLED"]), "trade_management": trade_management,
            "direction": "LONG" if setup.get("valid") and leg.get("direction") == "BULLISH" else "SHORT" if setup.get("valid") and leg.get("direction") == "BEARISH" else "NO TRADE",
            "movement_direction": "LONG" if setup.get("valid") and leg.get("direction") == "BULLISH" else "SHORT" if setup.get("valid") and leg.get("direction") == "BEARISH" else "UNAVAILABLE",
            "fib_direction": leg.get("direction", "UNAVAILABLE"),
            "fib_htf_aligned": bool(setup.get("valid") and leg.get("direction") == htf_context.get("direction")),
            "alignment_override": False,
            "targets": [], "rr1": None, "rr2": None, "risk": {"status": "RULE_BASED", "entry_risk_total": setup.get("entry_risk_total", 0.0)},
            "risk_score": None, "risk_level": "NOT_COMPUTED_UNTIL_FILL", "capital_allocation": setup.get("entry_risk_total", 0.0), "leverage": 1.0,
            "position_size": setup.get("position_size", {"status": "unavailable", "reason": "value_per_point_not_provided"}),
            "ml_prediction": ml, "ml_confidence": float(ml.get("confidence", 0.0) or 0.0),
            "ml_check": ml_check, "verification": ml_check, "verification_status": "CONFIRMATION_ONLY_ML_NON_BLOCKING",
            "sanity": {"passed": bool(setup.get("valid")), "errors": validation}, "news": {"status": "OPTIONAL_CONTEXT_NOT_REQUIRED"}, "news_status": "OPTIONAL_CONTEXT_NOT_REQUIRED",
            "validation": {"status": "PASSED" if setup.get("valid") else "BLOCKED", "errors": validation,
                           "hard_rules": ["closed_candles_only", "confirmed_swing_endpoints", "binance_supported_timeframes"],
                           "detector_consensus": (setup.get("leg_reconciliation") or {}).get("status", "INVALID")},
            "status": status, "validation": validation, "decision_source": "RULE_BASED_ALIREZA_STRATEGY", "ml_role": "SECOND_CONFIRMATION_NON_BLOCKING", "assumptions": ["Bullish LEG is the complete multi-candle span from a confirmed body swing low to a confirmed body swing high; bearish is mirrored. The structural anchors use min(open, close) for lows and max(open, close) for highs, never wick-only extremes. An endpoint without post-swing confirmation remains potential.", "Swing endpoints use two completed candles on each side by default; candidates are searched newest-first across the configured recent windows and source-pivot lookback, with the most extreme eligible body pivot used as the origin. Only closed LTF/HTF candles are used.", "The close-to-close path must make positive net progress in the HTF direction. A stricter directionality ratio may be configured; the minimum ATR gate is disabled by default and can be enabled explicitly.", "LEG and Fibonacci anchors are body-to-body. Only candidate legs that touch or break pre-existing price levels, support/resistance, a projected channel edge or an OB are selected for strategy qualification; touch/break is validated from candle bodies.", "HTF trend uses confirmed HTF swings and is context-only; direction remains rule-based and ML is confirmation-only.", "Position size is unavailable until balance and value_per_point are supplied."],
            "bar_policy": "closed_candles_only", "latency_ms": round((time.perf_counter() - started) * 1000, 2), "atr": atr(df),
            "run_id": f"{safe_slug(request.symbol)}_{safe_slug(request.timeframe)}_{stamp}", "saved_files": saved,
        }
        report["assumptions"].append("A structurally confirmed LEG is not by itself a strategy setup: it must touch or break at least one pre-existing swing support/resistance, projected channel boundary, order-block zone, or prior rolling/full-history price high/low. Only qualifying LEG candidates receive Fibonacci entries; this confluence rule is not a guarantee of outcome.")
        report["assumptions"].append("The chart-only Fibonacci scale uses 0/23.6/38.2/50/61.8/78.6/100 percent, with exact BODY_TO_BODY LEG start/end index, time, and price anchors. It is generated only when LEG and HTF directions agree; 0% is at the LEG end and 100% at its start. Entry levels remain a separate configurable subset.")
        if request.chart_path:
            try:
                report["chart_path"] = self._render_chart(df, report, request.chart_path, 0, request.chart_candles)
                saved["chart"] = report["chart_path"]
            except Exception as exc:
                warnings.append(f"chart_save_failed:{type(exc).__name__}:{exc}")
        elif request.save_chart:
            try:
                auto_chart = unique_path(self._out_dir(request), f"{safe_slug(request.symbol)}_{safe_slug(request.timeframe)}_{stamp}_chart", ".png")
                report["chart_path"] = self._render_chart(df, report, auto_chart, 0, request.chart_candles)
                saved["chart"] = report["chart_path"]
            except Exception as exc:
                warnings.append(f"chart_save_failed:{type(exc).__name__}:{exc}")
        if request.save_data and not request.raw_csv and source != "local_fallback":
            try:
                json_path = unique_path(self._out_dir(request), f"{safe_slug(request.symbol)}_{safe_slug(request.timeframe)}_{stamp}_report", ".json")
                saved["report_json"] = str(json_path)
                json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2, default=_json_default), encoding="utf-8")
            except Exception as exc:
                warnings.append(f"report_save_failed:{type(exc).__name__}")
        return report

def analyze(request: StrategyRequest | dict[str, Any]) -> dict[str, Any]:
    return StrategyService().analyze(request)
