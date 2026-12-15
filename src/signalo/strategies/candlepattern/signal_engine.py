"""Signal aggregation and pattern-based forecasting layer.

Separates:
  1. Pattern Detection  – geometric presence of a structure
  2. Pattern Forecasting – expected directional outcome after confirmation

confidence_score remains geometric quality, NOT a calibrated probability.
forecast fields are qualitative/directional unless historical calibration exists.
"""
from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

from .config import DEFAULT_CONFIG, PatternConfig

# Expected direction implied by pattern definition (not a trade guarantee)
PATTERN_BIAS: Dict[str, str] = {
    # reversal
    "head_and_shoulders_top": "bearish",
    "inverse_head_and_shoulders": "bullish",
    "double_top": "bearish",
    "double_bottom": "bullish",
    "triple_top": "bearish",
    "triple_bottom": "bullish",
    "rounding_bottom": "bullish",
    "rounding_top": "bearish",
    "broadening_formation": "neutral",
    "broadening_top": "bearish",
    "bump_and_run_reversal": "neutral",  # depends on direction field
    "v_bottom": "bullish",
    "v_top": "bearish",
    "inverse_cup_and_handle": "bearish",
    # continuation
    "bull_flag": "bullish",
    "bear_flag": "bearish",
    "bullish_pennant": "bullish",
    "bearish_pennant": "bearish",
    "symmetrical_triangle": "neutral",
    "ascending_triangle": "bullish",
    "descending_triangle": "bearish",
    "rectangle": "neutral",
    "ascending_channel": "bullish",
    "descending_channel": "bearish",
    "horizontal_channel": "neutral",
    "rising_wedge": "bearish",
    "falling_wedge": "bullish",
    "broadening_wedge": "neutral",
    "cup_and_handle": "bullish",
    "measured_move": "neutral",
    # breakout
    "breakout": "neutral",
    "breakout_and_retest": "neutral",
    "false_breakout": "neutral",
    "bull_trap": "bearish",
    "bear_trap": "bullish",
    "gap_patterns": "neutral",
    "island_reversal": "neutral",
    # candlestick
    "doji": "neutral",
    "hammer": "bullish",
    "hanging_man": "bearish",
    "inverted_hammer": "bullish",
    "shooting_star": "bearish",
    "bullish_engulfing": "bullish",
    "bearish_engulfing": "bearish",
    "bullish_harami": "bullish",
    "bearish_harami": "bearish",
    "dark_cloud_cover": "bearish",
    "piercing_line": "bullish",
    "morning_star": "bullish",
    "evening_star": "bearish",
    "three_white_soldiers": "bullish",
    "three_black_crows": "bearish",
    "bullish_marubozu": "bullish",
    "bearish_marubozu": "bearish",
    "spinning_top": "neutral",
    "dragonfly_doji": "bullish",
    "gravestone_doji": "bearish",
    "tweezer_top": "bearish",
    "tweezer_bottom": "bullish",
}

# Typical horizon in bars after confirmation (qualitative, not calibrated)
DEFAULT_HORIZON = {
    "candlestick": 3,
    "breakout": 8,
    "continuation": 12,
    "reversal": 15,
}


def _forecast_direction(pattern: Dict[str, Any]) -> str:
    explicit = pattern.get("direction")
    if explicit in ("bullish", "bearish"):
        return explicit
    return PATTERN_BIAS.get(pattern.get("pattern_id", ""), "unknown")


def _horizon(pattern: Dict[str, Any]) -> int:
    cat = pattern.get("pattern_category", "")
    return DEFAULT_HORIZON.get(cat, 8)


def enrich_pattern_with_forecast(
    pattern: Dict[str, Any],
    df: pd.DataFrame,
    cfg: PatternConfig = DEFAULT_CONFIG,
) -> Dict[str, Any]:
    """Attach forecast fields without claiming calibrated probability."""
    p = dict(pattern)
    end = int(p.get("end_index", len(df) - 1))
    end = min(max(0, end), len(df) - 1)
    ref_price = float(df["close"].iloc[end])
    direction = _forecast_direction(p)
    horizon = _horizon(p)

    inv = p.get("invalidation_price")
    trigger = p.get("trigger_price")

    # qualitative evidence strength from geometric confidence only
    conf = float(p.get("confidence_score", 0.5))
    evidence_quality = "strong" if conf >= 0.78 else ("moderate" if conf >= 0.65 else "weak")

    status = p.get("status", "forming")
    if status == "expired":
        forecast_status = "expired"
    elif status == "confirmed":
        forecast_status = "active"
    elif status == "forming":
        forecast_status = "provisional"
    else:
        forecast_status = status

    p["forecast_direction"] = direction
    p["forecast_horizon_bars"] = horizon
    p["reference_price"] = ref_price
    p["forecast_status"] = forecast_status
    p["evidence_quality"] = evidence_quality
    p["invalidation_condition"] = (
        f"close beyond {inv}" if inv is not None else "structure broken"
    )
    # never invent numeric probability
    p["forecast_note"] = (
        "Directional bias from pattern definition only; "
        "not a calibrated success probability."
    )
    return p


def analyze_signals(
    patterns: List[Dict[str, Any]],
    df: pd.DataFrame,
    cfg: PatternConfig = DEFAULT_CONFIG,
) -> Dict[str, Any]:
    """Aggregate patterns into a signal summary.

    Does NOT silently drop conflicting signals – records them.
    """
    enriched = [enrich_pattern_with_forecast(p, df, cfg) for p in patterns]

    active = [p for p in enriched if p.get("status") in ("confirmed", "forming")]
    expired = [p for p in enriched if p.get("status") == "expired"]

    bullish = [p for p in active if p.get("forecast_direction") == "bullish"]
    bearish = [p for p in active if p.get("forecast_direction") == "bearish"]
    neutral = [p for p in active if p.get("forecast_direction") in ("neutral", "unknown")]

    conflicts: List[Dict[str, Any]] = []
    if bullish and bearish:
        conflicts.append({
            "type": "directional_conflict",
            "bullish_count": len(bullish),
            "bearish_count": len(bearish),
            "bullish_ids": [p["pattern_id"] for p in bullish],
            "bearish_ids": [p["pattern_id"] for p in bearish],
        })

    # consensus only when one side clearly dominates by count * avg confidence
    def _side_score(group):
        if not group:
            return 0.0
        return sum(float(p.get("confidence_score", 0.5)) for p in group)

    b_score = _side_score(bullish)
    s_score = _side_score(bearish)
    if b_score > s_score * 1.25 and b_score > 0:
        consensus = "bullish"
    elif s_score > b_score * 1.25 and s_score > 0:
        consensus = "bearish"
    elif active:
        consensus = "mixed"
    else:
        consensus = "none"

    return {
        "patterns_enriched": enriched,
        "active_count": len(active),
        "expired_count": len(expired),
        "bullish_signals": [p["pattern_id"] for p in bullish],
        "bearish_signals": [p["pattern_id"] for p in bearish],
        "neutral_signals": [p["pattern_id"] for p in neutral],
        "conflicts": conflicts,
        "consensus_direction": consensus,
        "consensus_note": (
            "Consensus is a simple weighted vote of active pattern biases; "
            "not a statistical forecast."
        ),
    }
