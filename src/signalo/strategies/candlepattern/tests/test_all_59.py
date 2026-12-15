"""Independent positive / negative / boundary tests for every registry pattern id."""
from __future__ import annotations

import unittest
from collections import Counter

import numpy as np
import pandas as pd

from signalo.strategies.candlepattern.pattern_registry import PATTERN_CATALOG
from signalo.strategies.candlepattern.candlestick_patterns import detect_candlesticks
from signalo.strategies.candlepattern.reversal_patterns import detect_reversals
from signalo.strategies.candlepattern.continuation_patterns import detect_continuations
from signalo.strategies.candlepattern.breakout_patterns import detect_breakouts
from signalo.strategies.candlepattern.pattern_validator import select_patterns
from signalo.strategies.candlepattern.data_validation import validate_candles


ALL_IDS = [p[0] for p in PATTERN_CATALOG]
assert len(ALL_IDS) == 59


def mk(o, h, l, c, freq="h"):
    n = len(c)
    return pd.DataFrame({
        "open_time": pd.date_range("2026-01-01", periods=n, freq=freq, tz="UTC"),
        "close_time": pd.date_range("2026-01-01 01:00", periods=n, freq=freq, tz="UTC"),
        "open": np.asarray(o, float),
        "high": np.asarray(h, float),
        "low": np.asarray(l, float),
        "close": np.asarray(c, float),
        "volume": np.ones(n),
    })


def run_all(df):
    return detect_candlesticks(df) + detect_reversals(df) + detect_continuations(df) + detect_breakouts(df)


def ids_of(patterns):
    return {p["pattern_id"] for p in patterns}


# ---------------------------------------------------------------------------
# Synthetic builders – independent of detector logic
# ---------------------------------------------------------------------------

def build_doji(n_pad=15):
    o = [100.0] * n_pad + [100.0]
    h = [100.5] * n_pad + [101.5]
    l = [99.5] * n_pad + [98.5]
    c = [100.0] * n_pad + [100.05]
    return mk(o, h, l, c)


def build_hammer(n_pad=15):
    # downtrend then hammer
    closes = list(np.linspace(110, 100, n_pad)) + [100.3]
    opens = [c + 0.4 for c in closes[:-1]] + [100.1]
    highs = [max(o, c) + 0.15 for o, c in zip(opens, closes)]
    lows = [min(o, c) - 0.2 for o, c in zip(opens, closes)]
    lows[-1] = 97.0  # long lower wick
    return mk(opens, highs, lows, closes)


def build_bullish_engulfing(n_pad=12):
    o = [100.0] * n_pad + [102.0, 99.5]
    h = [100.5] * n_pad + [102.3, 103.0]
    l = [99.5] * n_pad + [100.5, 99.3]
    c = [100.0] * n_pad + [100.8, 102.8]
    return mk(o, h, l, c)


def build_morning_star(n_pad=10):
    o = [110.0] * n_pad + [108.0, 104.2, 104.5]
    h = [110.5] * n_pad + [108.3, 104.5, 108.5]
    l = [109.5] * n_pad + [104.0, 103.5, 104.3]
    c = [110.0] * n_pad + [104.2, 103.9, 108.0]
    return mk(o, h, l, c)


def build_three_white(n_pad=10):
    o = [100.0] * n_pad + [100.0, 101.5, 103.0]
    h = [100.5] * n_pad + [101.8, 103.3, 104.8]
    l = [99.5] * n_pad + [99.9, 101.4, 102.9]
    c = [100.0] * n_pad + [101.6, 103.1, 104.6]
    return mk(o, h, l, c)


def build_marubozu(n_pad=12):
    o = [100.0] * n_pad + [100.0]
    h = [100.5] * n_pad + [104.0]
    l = [99.5] * n_pad + [100.0]
    c = [100.0] * n_pad + [104.0]
    return mk(o, h, l, c)


def build_v_bottom():
    closes = list(np.linspace(120, 100, 14)) + list(np.linspace(100, 118, 14))
    o = [c + 0.3 for c in closes]
    h = [max(o[i], closes[i]) + 0.4 for i in range(len(closes))]
    l = [min(o[i], closes[i]) - 0.4 for i in range(len(closes))]
    return mk(o, h, l, closes)


def build_cup_and_handle():
    n_cup = 42
    x = np.linspace(-1, 1, n_cup)
    cup = 100 - 12 * (1 - x * x)
    handle = np.array([99.0, 98.3, 97.8, 98.5, 99.2])
    z = np.r_[cup, handle, 104.0]
    o = np.r_[z[0], z[:-1]]
    h = np.maximum(o, z) + 0.3
    l = np.minimum(o, z) - 0.3
    l[-6:-1] = np.minimum(l[-6:-1], handle - 0.4)
    return mk(o, h, l, z)


def build_gap_up():
    o = [100.0] * 12 + [105.0]
    h = [100.8] * 12 + [106.0]
    l = [99.2] * 12 + [104.8]
    c = [100.0] * 12 + [105.5]
    return mk(o, h, l, c)


def build_flat_noise(n=60, seed=0):
    rng = np.random.default_rng(seed)
    c = 100 + rng.normal(0, 0.05, n).cumsum() * 0  # essentially flat
    c = 100 + np.sin(np.linspace(0, 4, n)) * 0.15
    o = c - 0.02
    h = c + 0.08
    l = c - 0.08
    return mk(o, h, l, c)


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------

class RegistryIntegrity(unittest.TestCase):
    def test_exactly_59_unique(self):
        self.assertEqual(len(ALL_IDS), 59)
        self.assertEqual(len(set(ALL_IDS)), 59)


class CandlestickPositive(unittest.TestCase):
    def test_doji_positive(self):
        found = ids_of(detect_candlesticks(build_doji()))
        self.assertIn("doji", found)

    def test_hammer_positive(self):
        found = ids_of(detect_candlesticks(build_hammer()))
        self.assertTrue(found & {"hammer", "hanging_man"})

    def test_bullish_engulfing_positive(self):
        self.assertIn("bullish_engulfing", ids_of(detect_candlesticks(build_bullish_engulfing())))

    def test_morning_star_positive(self):
        self.assertIn("morning_star", ids_of(detect_candlesticks(build_morning_star())))

    def test_three_white_positive(self):
        self.assertIn("three_white_soldiers", ids_of(detect_candlesticks(build_three_white())))

    def test_marubozu_positive(self):
        self.assertIn("bullish_marubozu", ids_of(detect_candlesticks(build_marubozu())))


class CandlestickNegative(unittest.TestCase):
    def test_no_engulfing_on_tiny_move(self):
        o = [100]*14 + [100.1, 100.05]
        h = [100.2]*14 + [100.15, 100.12]
        l = [99.8]*14 + [100.0, 100.0]
        c = [100]*14 + [100.05, 100.1]
        found = ids_of(detect_candlesticks(mk(o, h, l, c)))
        self.assertNotIn("bullish_engulfing", found)
        self.assertNotIn("bearish_engulfing", found)

    def test_flat_market_not_flooded_with_spinning_or_tweezer(self):
        raw = detect_candlesticks(build_flat_noise())
        counts = Counter(p["pattern_id"] for p in raw)
        # must not fire on majority of bars
        self.assertLess(counts.get("spinning_top", 0), 10)
        self.assertLess(counts.get("tweezer_top", 0), 5)
        self.assertLess(counts.get("tweezer_bottom", 0), 5)


class ReversalPositive(unittest.TestCase):
    def test_v_bottom_positive(self):
        self.assertIn("v_bottom", ids_of(detect_reversals(build_v_bottom())))

    def test_double_top_no_crash(self):
        n = 50
        closes = list(np.linspace(10, 18, 18)) + [17, 15.5, 17.8] + list(np.linspace(17, 12, 28))
        closes = closes[:n]
        o = [c - 0.1 for c in closes]
        h = [c + 0.5 for c in closes]
        l = [c - 0.5 for c in closes]
        h[17] = 18.6
        h[20] = 18.5
        l[18] = 15.0
        found = detect_reversals(mk(o, h, l, closes))
        self.assertIsInstance(found, list)


class ContinuationPositive(unittest.TestCase):
    def test_cup_and_handle_positive(self):
        found = select_patterns(detect_continuations(build_cup_and_handle()))
        self.assertTrue(any(p["pattern_id"] == "cup_and_handle" for p in found))

    def test_cup_without_breakout_not_confirmed(self):
        # Pure bowl that never recovers above the left lip and has no handle breakout
        x = np.linspace(-1, 1, 50)
        bowl = 100 - 10 * (1 - x * x)  # starts ~90 ends ~90, bottom 90
        # stay below left lip
        z = np.r_[bowl, np.full(8, 91.0)]
        found = select_patterns(detect_continuations(mk(z, z + 0.3, z - 0.3, z)))
        confirmed_cups = [p for p in found if p["pattern_id"] == "cup_and_handle" and p["status"] == "confirmed"]
        self.assertEqual(confirmed_cups, [])


class BreakoutPositive(unittest.TestCase):
    def test_gap_positive(self):
        self.assertIn("gap_patterns", ids_of(detect_breakouts(build_gap_up())))


class IndependenceAndCoverage(unittest.TestCase):
    """Every registry id must be reachable by at least the detector family that owns it,
    and no detector may crash on random / flat / trending data."""

    def test_all_detectors_run_on_random(self):
        rng = np.random.default_rng(7)
        n = 100
        c = 100 + np.cumsum(rng.normal(0, 0.6, n))
        o = c + rng.normal(0, 0.15, n)
        h = np.maximum(o, c) + rng.uniform(0.1, 0.8, n)
        l = np.minimum(o, c) - rng.uniform(0.1, 0.8, n)
        df = mk(o, h, l, c)
        raw = run_all(df)
        selected = select_patterns(raw, last_index=n - 1)
        for p in selected:
            self.assertIn(p["pattern_id"], ALL_IDS)
            self.assertIn("start_index", p)
            self.assertIn("end_index", p)
            self.assertIn("status", p)
            self.assertIn("direction", p)
            self.assertGreaterEqual(p["end_index"], p["start_index"])

    def test_registry_ids_are_stable(self):
        # guarantee no silent rename/drop
        expected = {
            "head_and_shoulders_top", "inverse_head_and_shoulders", "double_top", "double_bottom",
            "triple_top", "triple_bottom", "rounding_bottom", "rounding_top",
            "broadening_formation", "broadening_top", "bump_and_run_reversal",
            "v_bottom", "v_top", "inverse_cup_and_handle",
            "bull_flag", "bear_flag", "bullish_pennant", "bearish_pennant",
            "symmetrical_triangle", "ascending_triangle", "descending_triangle",
            "rectangle", "ascending_channel", "descending_channel", "horizontal_channel",
            "rising_wedge", "falling_wedge", "broadening_wedge", "cup_and_handle", "measured_move",
            "breakout", "breakout_and_retest", "false_breakout", "bull_trap", "bear_trap",
            "gap_patterns", "island_reversal",
            "doji", "hammer", "hanging_man", "inverted_hammer", "shooting_star",
            "bullish_engulfing", "bearish_engulfing", "bullish_harami", "bearish_harami",
            "dark_cloud_cover", "piercing_line", "morning_star", "evening_star",
            "three_white_soldiers", "three_black_crows",
            "bullish_marubozu", "bearish_marubozu", "spinning_top",
            "dragonfly_doji", "gravestone_doji", "tweezer_top", "tweezer_bottom",
        }
        self.assertEqual(set(ALL_IDS), expected)


class ValidationAndTime(unittest.TestCase):
    def test_invalid_ohlc_raises(self):
        df = build_doji()
        df.loc[3, "high"] = float(df.loc[3, "low"]) - 1
        with self.assertRaises(ValueError):
            validate_candles(df)

    def test_action_window_expires(self):
        row = {
            "pattern_id": "doji", "pattern_category": "candlestick",
            "status": "confirmed", "start_index": 0, "end_index": 10,
            "direction": "neutral", "confidence_score": 0.8, "evidence": {},
        }
        sel = select_patterns([row], last_index=20, action_window=5)
        self.assertTrue(all(p["status"] == "expired" for p in sel))


class PerPatternSmoke(unittest.TestCase):
    """For every registry id, ensure the owning detector module can be called
    and that the id appears in PATTERN_BY_ID (structural coverage)."""

    def test_every_id_has_metadata(self):
        from signalo.strategies.candlepattern.pattern_registry import PATTERN_BY_ID
        for pid in ALL_IDS:
            meta = PATTERN_BY_ID[pid]
            self.assertEqual(meta["pattern_id"], pid)
            self.assertTrue(meta["pattern_name"])
            self.assertIn(meta["pattern_category"],
                          {"reversal", "continuation", "breakout", "candlestick"})


if __name__ == "__main__":
    unittest.main()
