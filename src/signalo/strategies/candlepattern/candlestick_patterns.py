"""Japanese candlestick pattern detectors (38-59).

Each detector uses explicit geometric ratios and optional prior-trend context.
confidence_score is geometric quality only, never a trade success probability.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

from .config import DEFAULT_CONFIG, PatternConfig
from .geometry import atr, atr_at, candle_metrics, trend_at, near_equal
from .pattern_common import make_record


def _single(df, i, pid, direction, status, score, evidence, cfg):
    m = candle_metrics(df, i)
    return make_record(
        df, pid, i, i, direction, status,
        m["close"], None,
        [("candle", i, m["close"])],
        [], evidence, score, i if status == "confirmed" else None, i, cfg,
    )


def detect_candlesticks(df: pd.DataFrame, cfg: PatternConfig = DEFAULT_CONFIG) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    n = len(df)
    if n < 3:
        return out
    atr_series = atr(df)
    av = float(atr_series.iloc[-1])

    for i in range(n):
        m = candle_metrics(df, i)
        br = m["body_ratio"]
        uw = m["upper_wick_ratio"]
        lw = m["lower_wick_ratio"]
        rng = m["range"]
        bar_atr = float(atr_series.iloc[i]) if np.isfinite(atr_series.iloc[i]) and atr_series.iloc[i] > 0 else av

        # --- Doji family ---
        if br <= cfg.doji_body_ratio and rng >= max(bar_atr * 0.3, abs(m['close']) * 0.0015):
            evidence = {"body_ratio": br, "upper_wick_ratio": uw, "lower_wick_ratio": lw, "range": rng}
            if lw >= 0.6 and uw <= 0.15:
                out.append(_single(df, i, "dragonfly_doji", "bullish", "confirmed", 0.78, evidence, cfg))
            elif uw >= 0.6 and lw <= 0.15:
                out.append(_single(df, i, "gravestone_doji", "bearish", "confirmed", 0.78, evidence, cfg))
            else:
                out.append(_single(df, i, "doji", "neutral", "confirmed", 0.70, evidence, cfg))

        # --- Spinning top ---
        # Require range >= 0.4 ATR so flat/noise bars are not classified
        if (cfg.doji_body_ratio < br <= cfg.small_body_ratio
                and uw >= 0.25 and lw >= 0.25
                and rng >= max(bar_atr * 0.5, abs(m['close']) * 0.002)):
            out.append(_single(df, i, "spinning_top", "neutral", "confirmed", 0.68,
                               {"body_ratio": br, "upper_wick_ratio": uw, "lower_wick_ratio": lw, "range_atr": rng / max(av, 1e-12)}, cfg))

        # --- Marubozu ---
        if br >= cfg.strong_body_ratio and uw <= 0.08 and lw <= 0.08:
            pid = "bullish_marubozu" if m["is_bull"] else "bearish_marubozu"
            direction = "bullish" if m["is_bull"] else "bearish"
            out.append(_single(df, i, pid, direction, "confirmed", 0.80,
                               {"body_ratio": br, "upper_wick_ratio": uw, "lower_wick_ratio": lw}, cfg))

        # --- Hammer / Hanging Man ---
        if br <= 0.35 and lw >= br * cfg.wick_body_multiple and uw <= 0.15:
            prior = trend_at(df, i - 1, cfg.trend_lookback) if i >= cfg.trend_lookback else "unknown"
            evidence = {"body_ratio": br, "lower_wick_ratio": lw, "upper_wick_ratio": uw, "prior_trend": prior}
            if prior == "down":
                out.append(_single(df, i, "hammer", "bullish", "confirmed", 0.75, evidence, cfg))
            elif prior == "up":
                out.append(_single(df, i, "hanging_man", "bearish", "confirmed", 0.75, evidence, cfg))
            else:
                # shape only, no directional confirmation
                out.append(_single(df, i, "hammer", "neutral", "forming", 0.55, evidence, cfg))

        # --- Inverted Hammer / Shooting Star ---
        if br <= 0.35 and uw >= br * cfg.wick_body_multiple and lw <= 0.15:
            prior = trend_at(df, i - 1, cfg.trend_lookback) if i >= cfg.trend_lookback else "unknown"
            evidence = {"body_ratio": br, "upper_wick_ratio": uw, "lower_wick_ratio": lw, "prior_trend": prior}
            if prior == "down":
                out.append(_single(df, i, "inverted_hammer", "bullish", "confirmed", 0.75, evidence, cfg))
            elif prior == "up":
                out.append(_single(df, i, "shooting_star", "bearish", "confirmed", 0.75, evidence, cfg))
            else:
                out.append(_single(df, i, "inverted_hammer", "neutral", "forming", 0.55, evidence, cfg))

    # --- Two-candle patterns ---
    for i in range(1, n):
        m0 = candle_metrics(df, i - 1)
        m1 = candle_metrics(df, i)
        body0 = m0["body"]
        body1 = m1["body"]
        if body0 < 1e-12:
            continue

        # Bullish Engulfing
        if m0["is_bear"] and m1["is_bull"] and body0 >= av * 0.25 and body1 >= av * 0.25:
            covers = m1["open"] <= m0["close"] and m1["close"] >= m0["open"]
            cover_pct = body1 / body0 if body0 > 0 else 0
            if covers and cover_pct >= 1.0:
                prior = trend_at(df, i - 2, cfg.trend_lookback) if i >= 2 else "unknown"
                score = 0.82 if prior == "down" else 0.70
                out.append(make_record(
                    df, "bullish_engulfing", i - 1, i, "bullish", "confirmed",
                    m1["close"], m0["low"],
                    [("first", i - 1, m0["close"]), ("second", i, m1["close"])],
                    [], {"cover_pct": cover_pct, "prior_trend": prior}, score, i, i, cfg,
                ))

        # Bearish Engulfing
        if m0["is_bull"] and m1["is_bear"] and body0 >= av * 0.25 and body1 >= av * 0.25:
            covers = m1["open"] >= m0["close"] and m1["close"] <= m0["open"]
            cover_pct = body1 / body0 if body0 > 0 else 0
            if covers and cover_pct >= 1.0:
                prior = trend_at(df, i - 2, cfg.trend_lookback) if i >= 2 else "unknown"
                score = 0.82 if prior == "up" else 0.70
                out.append(make_record(
                    df, "bearish_engulfing", i - 1, i, "bearish", "confirmed",
                    m1["close"], m0["high"],
                    [("first", i - 1, m0["close"]), ("second", i, m1["close"])],
                    [], {"cover_pct": cover_pct, "prior_trend": prior}, score, i, i, cfg,
                ))

        # Bullish Harami
        if m0["is_bear"] and body0 > body1 * 1.5:
            inside = m1["open"] >= min(m0["open"], m0["close"]) and m1["close"] <= max(m0["open"], m0["close"])
            if inside and m1["is_bull"]:
                prior = trend_at(df, i - 2, cfg.trend_lookback) if i >= 2 else "unknown"
                out.append(make_record(
                    df, "bullish_harami", i - 1, i, "bullish", "confirmed",
                    m1["close"], m0["low"],
                    [("first", i - 1, m0["close"]), ("second", i, m1["close"])],
                    [], {"body_ratio_first": m0["body_ratio"], "prior_trend": prior}, 0.72, i, i, cfg,
                ))

        # Bearish Harami
        if m0["is_bull"] and body0 > body1 * 1.5:
            inside = m1["open"] <= max(m0["open"], m0["close"]) and m1["close"] >= min(m0["open"], m0["close"])
            if inside and m1["is_bear"]:
                prior = trend_at(df, i - 2, cfg.trend_lookback) if i >= 2 else "unknown"
                out.append(make_record(
                    df, "bearish_harami", i - 1, i, "bearish", "confirmed",
                    m1["close"], m0["high"],
                    [("first", i - 1, m0["close"]), ("second", i, m1["close"])],
                    [], {"body_ratio_first": m0["body_ratio"], "prior_trend": prior}, 0.72, i, i, cfg,
                ))

        # Dark Cloud Cover
        if m0["is_bull"] and m1["is_bear"]:
            mid0 = (m0["open"] + m0["close"]) / 2
            penetrates = m1["close"] < mid0 and m1["close"] > m0["open"]
            opens_above = m1["open"] >= m0["close"] * 0.998  # allow no-gap markets
            if penetrates and opens_above and body0 > av * 0.3:
                prior = trend_at(df, i - 2, cfg.trend_lookback) if i >= 2 else "unknown"
                penetration = (m0["close"] - m1["close"]) / body0
                out.append(make_record(
                    df, "dark_cloud_cover", i - 1, i, "bearish", "confirmed",
                    m1["close"], m0["high"],
                    [("first", i - 1, m0["close"]), ("second", i, m1["close"])],
                    [], {"penetration": penetration, "prior_trend": prior}, 0.74, i, i, cfg,
                ))

        # Piercing Line
        if m0["is_bear"] and m1["is_bull"]:
            mid0 = (m0["open"] + m0["close"]) / 2
            penetrates = m1["close"] > mid0 and m1["close"] < m0["open"]
            opens_below = m1["open"] <= m0["close"] * 1.002
            if penetrates and opens_below and body0 > av * 0.3:
                prior = trend_at(df, i - 2, cfg.trend_lookback) if i >= 2 else "unknown"
                penetration = (m1["close"] - m0["close"]) / body0
                out.append(make_record(
                    df, "piercing_line", i - 1, i, "bullish", "confirmed",
                    m1["close"], m0["low"],
                    [("first", i - 1, m0["close"]), ("second", i, m1["close"])],
                    [], {"penetration": penetration, "prior_trend": prior}, 0.74, i, i, cfg,
                ))

        # Tweezer Top – two independent highs within tight tolerance after an up-move
        if abs(m0["high"] - m1["high"]) <= max(av * 0.20, abs(m0["high"]) * 0.003):
            prior = trend_at(df, i - 2, cfg.trend_lookback) if i >= 2 else "unknown"
            # require prior uptrend AND second candle shows rejection (bearish close or long upper wick)
            rejection = m1["is_bear"] or m1["upper_wick_ratio"] >= 0.3
            if prior == "up" and rejection and m0["range"] >= av * 0.3 and m1["range"] >= av * 0.3:
                out.append(make_record(
                    df, "tweezer_top", i - 1, i, "bearish", "confirmed",
                    m1["close"], max(m0["high"], m1["high"]),
                    [("first_high", i - 1, m0["high"]), ("second_high", i, m1["high"])],
                    [], {"high_diff": abs(m0["high"] - m1["high"]), "prior_trend": prior}, 0.70, i, i, cfg,
                ))

        # Tweezer Bottom
        if abs(m0["low"] - m1["low"]) <= max(av * 0.20, abs(m0["low"]) * 0.003):
            prior = trend_at(df, i - 2, cfg.trend_lookback) if i >= 2 else "unknown"
            rejection = m1["is_bull"] or m1["lower_wick_ratio"] >= 0.3
            if prior == "down" and rejection and m0["range"] >= av * 0.3 and m1["range"] >= av * 0.3:
                out.append(make_record(
                    df, "tweezer_bottom", i - 1, i, "bullish", "confirmed",
                    m1["close"], min(m0["low"], m1["low"]),
                    [("first_low", i - 1, m0["low"]), ("second_low", i, m1["low"])],
                    [], {"low_diff": abs(m0["low"] - m1["low"]), "prior_trend": prior}, 0.70, i, i, cfg,
                ))

    # --- Three-candle patterns ---
    for i in range(2, n):
        m0 = candle_metrics(df, i - 2)
        m1 = candle_metrics(df, i - 1)
        m2 = candle_metrics(df, i)

        # Morning Star
        if m0["is_bear"] and m0["body_ratio"] >= 0.4 and m1["body_ratio"] <= 0.3 and m2["is_bull"] and m2["body_ratio"] >= 0.4:
            recovery = (m2["close"] - m0["close"]) / max(m0["body"], 1e-12)
            if recovery >= 0.5:
                prior = trend_at(df, i - 3, cfg.trend_lookback) if i >= 3 else "unknown"
                out.append(make_record(
                    df, "morning_star", i - 2, i, "bullish", "confirmed",
                    m2["close"], m0["low"],
                    [("first", i - 2, m0["close"]), ("star", i - 1, m1["close"]), ("third", i, m2["close"])],
                    [], {"recovery": recovery, "prior_trend": prior}, 0.80, i, i, cfg,
                ))

        # Evening Star
        if m0["is_bull"] and m0["body_ratio"] >= 0.4 and m1["body_ratio"] <= 0.3 and m2["is_bear"] and m2["body_ratio"] >= 0.4:
            penetration = (m0["close"] - m2["close"]) / max(m0["body"], 1e-12)
            if penetration >= 0.5:
                prior = trend_at(df, i - 3, cfg.trend_lookback) if i >= 3 else "unknown"
                out.append(make_record(
                    df, "evening_star", i - 2, i, "bearish", "confirmed",
                    m2["close"], m0["high"],
                    [("first", i - 2, m0["close"]), ("star", i - 1, m1["close"]), ("third", i, m2["close"])],
                    [], {"penetration": penetration, "prior_trend": prior}, 0.80, i, i, cfg,
                ))

        # Three White Soldiers
        if (m0["is_bull"] and m1["is_bull"] and m2["is_bull"]
                and m0["body_ratio"] >= 0.5 and m1["body_ratio"] >= 0.5 and m2["body_ratio"] >= 0.5
                and m1["close"] > m0["close"] and m2["close"] > m1["close"]
                and m1["open"] >= min(m0["open"], m0["close"]) and m2["open"] >= min(m1["open"], m1["close"])):
            out.append(make_record(
                df, "three_white_soldiers", i - 2, i, "bullish", "confirmed",
                m2["close"], m0["low"],
                [("first", i - 2, m0["close"]), ("second", i - 1, m1["close"]), ("third", i, m2["close"])],
                [], {"closes": [m0["close"], m1["close"], m2["close"]]}, 0.82, i, i, cfg,
            ))

        # Three Black Crows
        if (m0["is_bear"] and m1["is_bear"] and m2["is_bear"]
                and m0["body_ratio"] >= 0.5 and m1["body_ratio"] >= 0.5 and m2["body_ratio"] >= 0.5
                and m1["close"] < m0["close"] and m2["close"] < m1["close"]
                and m1["open"] <= max(m0["open"], m0["close"]) and m2["open"] <= max(m1["open"], m1["close"])):
            out.append(make_record(
                df, "three_black_crows", i - 2, i, "bearish", "confirmed",
                m2["close"], m0["high"],
                [("first", i - 2, m0["close"]), ("second", i - 1, m1["close"]), ("third", i, m2["close"])],
                [], {"closes": [m0["close"], m1["close"], m2["close"]]}, 0.82, i, i, cfg,
            ))

    return out


