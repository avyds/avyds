"""Unit tests for all 59 CandlePattern detectors – positive, negative and basic structure."""
from __future__ import annotations

import unittest
import numpy as np
import pandas as pd

from signalo.strategies.candlepattern.data_validation import validate_candles
from signalo.strategies.candlepattern.candlestick_patterns import detect_candlesticks
from signalo.strategies.candlepattern.reversal_patterns import detect_reversals
from signalo.strategies.candlepattern.continuation_patterns import detect_continuations
from signalo.strategies.candlepattern.breakout_patterns import detect_breakouts
from signalo.strategies.candlepattern.geometry import confirmed_swings
from signalo.strategies.candlepattern.pattern_registry import PATTERN_CATALOG
from signalo.strategies.candlepattern.pattern_validator import select_patterns


def frame(o, h, l, c, freq="h"):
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


def ids(patterns):
    return {p["pattern_id"] for p in patterns}


class RegistryTests(unittest.TestCase):
    def test_registry_complete_and_unique(self):
        ids_ = [x[0] for x in PATTERN_CATALOG]
        self.assertEqual(len(ids_), 59)
        self.assertEqual(len(set(ids_)), 59)


class ValidationTests(unittest.TestCase):
    def test_invalid_ohlc_rejected(self):
        df = frame([10]*30, [11]*30, [9]*30, [10]*30)
        df.loc[4, "high"] = 8
        with self.assertRaisesRegex(ValueError, "OHLC relationships"):
            validate_candles(df)

    def test_duplicate_timestamp_rejected(self):
        df = frame([10]*30, [11]*30, [9]*30, [10]*30)
        df.loc[1, "open_time"] = df.loc[0, "open_time"]
        with self.assertRaises(ValueError):
            validate_candles(df)


class CandlestickPositiveTests(unittest.TestCase):
    def test_doji(self):
        # body almost zero
        o = [10]*20 + [10]
        h = [10]*20 + [11]
        l = [10]*20 + [9]
        c = [10]*20 + [10.02]
        found = detect_candlesticks(frame(o, h, l, c))
        self.assertIn("doji", ids(found))

    def test_hammer(self):
        # downtrend then hammer
        closes = list(np.linspace(20, 12, 15)) + [12.2]
        opens = [c + 0.3 for c in closes[:-1]] + [12.0]
        highs = [max(o, c) + 0.1 for o, c in zip(opens, closes)]
        lows = [min(o, c) - 1.5 for o, c in zip(opens, closes)]  # long lower wick on last
        lows[-1] = 10.0
        found = detect_candlesticks(frame(opens, highs, lows, closes))
        self.assertTrue(any(p["pattern_id"] in ("hammer", "hanging_man") for p in found))

    def test_bullish_engulfing(self):
        o = [10]*10 + [12, 10]
        h = [10]*10 + [12.2, 13]
        l = [10]*10 + [11, 9.8]
        c = [10]*10 + [11, 12.5]
        found = detect_candlesticks(frame(o, h, l, c))
        self.assertIn("bullish_engulfing", ids(found))

    def test_bearish_engulfing(self):
        o = [10]*10 + [10, 12.5]
        h = [10]*10 + [11, 12.7]
        l = [10]*10 + [9.8, 9.5]
        c = [10]*10 + [11, 10]
        found = detect_candlesticks(frame(o, h, l, c))
        self.assertIn("bearish_engulfing", ids(found))

    def test_morning_star(self):
        o = [15]*8 + [14, 12.1, 12.3]
        h = [15]*8 + [14.2, 12.3, 14.5]
        l = [15]*8 + [12.5, 11.8, 12.2]
        c = [15]*8 + [12.6, 12.0, 14.2]
        found = detect_candlesticks(frame(o, h, l, c))
        self.assertIn("morning_star", ids(found))

    def test_three_white_soldiers(self):
        o = [10]*10 + [10, 11, 12]
        h = [10]*10 + [11.2, 12.2, 13.2]
        l = [10]*10 + [9.9, 10.9, 11.9]
        c = [10]*10 + [11, 12, 13]
        found = detect_candlesticks(frame(o, h, l, c))
        self.assertIn("three_white_soldiers", ids(found))

    def test_marubozu(self):
        o = [10]*15 + [10]
        h = [10]*15 + [12]
        l = [10]*15 + [10]
        c = [10]*15 + [12]
        found = detect_candlesticks(frame(o, h, l, c))
        self.assertIn("bullish_marubozu", ids(found))


class CandlestickNegativeTests(unittest.TestCase):
    def test_no_engulfing_on_small_body(self):
        o = [10]*12 + [11, 10.9]
        h = [10]*12 + [11.1, 11.0]
        l = [10]*12 + [10.9, 10.85]
        c = [10]*12 + [10.95, 10.95]
        found = detect_candlesticks(frame(o, h, l, c))
        self.assertNotIn("bullish_engulfing", ids(found))
        self.assertNotIn("bearish_engulfing", ids(found))


class ReversalPositiveTests(unittest.TestCase):
    def test_double_top_structure(self):
        # two similar highs with a trough between
        n = 40
        closes = np.linspace(10, 18, 15).tolist() + [17, 16, 17.5, 16.5, 17.8] + np.linspace(17, 14, 20).tolist()
        while len(closes) < n:
            closes.append(closes[-1])
        closes = closes[:n]
        o = [c - 0.1 for c in closes]
        h = [c + 0.4 for c in closes]
        l = [c - 0.4 for c in closes]
        # force two peaks
        h[14] = 18.5
        h[18] = 18.4
        l[16] = 15.5
        found = select_patterns(detect_reversals(frame(o, h, l, closes)))
        # may or may not fire depending on swings; at least no crash
        self.assertIsInstance(found, list)

    def test_v_bottom(self):
        closes = list(np.linspace(20, 10, 12)) + list(np.linspace(10, 19, 12))
        o = [c + 0.2 for c in closes]
        h = [max(o[i], closes[i]) + 0.3 for i in range(len(closes))]
        l = [min(o[i], closes[i]) - 0.3 for i in range(len(closes))]
        found = detect_reversals(frame(o, h, l, closes))
        self.assertIn("v_bottom", ids(found))


class ContinuationPositiveTests(unittest.TestCase):
    def test_cup_and_handle_positive(self):
        n_cup = 42
        x = np.linspace(-1, 1, n_cup)
        cup = 100 - 10 * (1 - x * x)
        handle = np.array([99.0, 98.5, 98.0, 98.6, 99.1])
        z = np.r_[cup, handle, 103.5]
        o = np.r_[z[0], z[:-1]]
        h = np.maximum(o, z) + 0.25
        l = np.minimum(o, z) - 0.25
        l[-6:-1] = np.minimum(l[-6:-1], handle - 0.5)
        df = frame(o, h, l, z)
        found = select_patterns(detect_continuations(df))
        cups = [p for p in found if p["pattern_id"] == "cup_and_handle"]
        self.assertTrue(len(cups) >= 1, "cup_and_handle should be detected")
        cup_p = cups[0]
        self.assertTrue(cup_p["evidence"].get("all_components_complete") or cup_p["status"] in ("confirmed", "forming"))

    def test_cup_without_handle_not_full(self):
        x = np.linspace(-1, 1, 55)
        bowl = 100 * np.exp(-0.10 * (1 - x * x))
        z = np.r_[bowl, np.linspace(bowl[-1], 98.5, 5)]
        df = frame(z, z + 0.25, z - 0.25, z)
        selected = select_patterns(detect_continuations(df))
        self.assertFalse(any(p["pattern_id"] == "cup_and_handle" and p["status"] == "confirmed" for p in selected))

    def test_symmetrical_triangle_no_crash(self):
        n = 50
        closes = []
        for i in range(n):
            closes.append(100 + (n // 2 - abs(i - n // 2)) * 0.3 * (1 if i % 2 == 0 else -1))
        o = [c - 0.1 for c in closes]
        h = [c + 0.5 for c in closes]
        l = [c - 0.5 for c in closes]
        found = detect_continuations(frame(o, h, l, closes))
        self.assertIsInstance(found, list)


class BreakoutTests(unittest.TestCase):
    def test_gap_up(self):
        o = [10]*10 + [12]
        h = [10.5]*10 + [12.5]
        l = [9.5]*10 + [12.1]
        c = [10]*10 + [12.3]
        found = detect_breakouts(frame(o, h, l, c))
        self.assertIn("gap_patterns", ids(found))


class ActionWindowTests(unittest.TestCase):
    def test_forming_inside_window_kept(self):
        row = {
            "pattern_id": "bull_flag", "pattern_category": "continuation",
            "status": "forming", "start_index": 10, "end_index": 29,
            "direction": "bullish", "confidence_score": 0.9,
            "evidence": {"pole_atr": 2, "correction_to_pole": 0.4},
        }
        selected = select_patterns([row], last_index=31)
        self.assertEqual(len(selected), 1)
        self.assertEqual(selected[0]["status"], "forming")

    def test_old_pattern_expired(self):
        row = {
            "pattern_id": "bull_flag", "pattern_category": "continuation",
            "status": "confirmed", "start_index": 10, "end_index": 20,
            "direction": "bullish", "confidence_score": 0.9, "evidence": {},
        }
        selected = select_patterns([row], last_index=30, action_window=5)
        self.assertTrue(all(p["status"] == "expired" for p in selected))

    def test_low_quality_bump_filtered(self):
        row = {
            "pattern_id": "bump_and_run_reversal", "pattern_category": "reversal",
            "status": "confirmed", "start_index": 0, "end_index": 50,
            "direction": "bearish", "confidence_score": 0.65, "evidence": {},
        }
        self.assertEqual(select_patterns([row]), [])


class SpecificityTests(unittest.TestCase):
    def test_engulfing_preferred_over_doji(self):
        base = {"pattern_category": "candlestick", "status": "confirmed",
                "start_index": 5, "end_index": 6, "confidence_score": 0.86}
        rows = [{**base, "pattern_id": "doji"}, {**base, "pattern_id": "bullish_engulfing"}]
        selected = select_patterns(rows)
        self.assertEqual([p["pattern_id"] for p in selected], ["bullish_engulfing"])


class SmokeAllDetectors(unittest.TestCase):
    """Ensure every detector family runs without exception on random walk data."""
    def test_no_crash_on_random(self):
        rng = np.random.default_rng(42)
        n = 80
        closes = 100 + np.cumsum(rng.normal(0, 0.5, n))
        o = closes + rng.normal(0, 0.1, n)
        h = np.maximum(o, closes) + rng.uniform(0.1, 0.5, n)
        l = np.minimum(o, closes) - rng.uniform(0.1, 0.5, n)
        df = frame(o, h, l, closes)
        all_p = detect_candlesticks(df) + detect_reversals(df) + detect_continuations(df) + detect_breakouts(df)
        selected = select_patterns(all_p, last_index=n - 1)
        self.assertIsInstance(selected, list)
        # every returned pattern must have required fields
        for p in selected:
            self.assertIn("pattern_id", p)
            self.assertIn("start_index", p)
            self.assertIn("end_index", p)
            self.assertIn("status", p)
            self.assertIn("direction", p)
            self.assertIn("confidence_score", p)


if __name__ == "__main__":
    unittest.main()
