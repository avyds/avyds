"""Tunable geometric thresholds for CandlePattern (not calibrated trade probabilities)."""
from dataclasses import dataclass

@dataclass(frozen=True)
class PatternConfig:
    swing_left: int = 2
    swing_right: int = 2
    min_history: int = 30
    price_tolerance_pct: float = 0.008
    atr_tolerance: float = 0.35
    breakout_atr: float = 0.15
    doji_body_ratio: float = 0.05
    small_body_ratio: float = 0.25
    strong_body_ratio: float = 0.70
    wick_body_multiple: float = 2.5
    trend_lookback: int = 8
    structure_window: int = 100
    min_pattern_bars: int = 5
    max_pattern_bars: int = 120
    max_retest_bars: int = 12
    gap_min_pct: float = 0.002

DEFAULT_CONFIG = PatternConfig()
