"""Tests for the rewritten LEG definition (price floor <-> price ceiling).

Specification covered here:

1. price ceilings/floors are detected before any LEG is searched;
2. a candidate LEG must actually travel between a floor and a ceiling;
3. there is no candle-count limit on the search;
4. the scan starts at the newest candle and stops at the first LEG found;
5. AlirezaStrategy keeps only the newest such LEG, TechnicalView draws all of them;
6. Fibonacci follows the HTF direction and is anchored on the LEG floor/ceiling;
7. the AlirezaStrategy chart viewport is exactly the newest 70 candles.
"""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import pandas as pd

from signalo.strategies.alirezastrategy.leg_definition import (
    PRICE_CEILING,
    PRICE_FLOOR,
    confirmed_price_extremes,
    detect_legs,
    travels_between_floor_and_ceiling,
)
from signalo.strategies.alirezastrategy.strategy_rules import (
    build_leg_fibonacci_chart,
    detect_all_legs,
    detect_ltf_leg,
    golden_fibonacci_band,
)


def candle(o, h, l, c, i=0):
    """A single 1h candle; the timestamp must stay valid for indices > 59."""
    return {"open_time": (pd.Timestamp("2026-01-01", tz="UTC") + pd.Timedelta(hours=int(i))).isoformat(),
            "open": o, "high": h, "low": l, "close": c, "volume": 1.0}


def flat_frame(n, overrides=None):
    rows = [candle(100.0, 100.2, 99.8, 100.0, i) for i in range(n)]
    for index, values in (overrides or {}).items():
        rows[index] = candle(*values, i=index)
    return pd.DataFrame(rows)


class PriceExtremeTests(unittest.TestCase):
    def test_price_ceilings_and_floors_are_read_from_open_close_bodies(self):
        rows = [candle(100.0, 100.2, 99.8, 100.0, i) for i in range(12)]
        # A pure wick spike must not create a ceiling or a floor.
        rows[5] = candle(100.0, 150.0, 50.0, 100.0, 5)
        rows[7] = candle(100.0, 120.0, 90.0, 105.0, 7)
        rows[9] = candle(104.0, 106.0, 80.0, 95.0, 9)
        extremes = confirmed_price_extremes(pd.DataFrame(rows), 2, 2, "body")
        ceilings = [item["price"] for item in extremes["ceilings"]]
        floors = [item["price"] for item in extremes["floors"]]
        self.assertIn(105.0, ceilings)          # body high of bar 7
        self.assertNotIn(150.0, ceilings)       # wick high of bar 5
        self.assertIn(95.0, floors)             # body low of bar 9
        self.assertNotIn(50.0, floors)          # wick low of bar 5
        self.assertEqual({item["kind"] for item in extremes["ceilings"]}, {PRICE_CEILING})
        self.assertEqual({item["kind"] for item in extremes["floors"]}, {PRICE_FLOOR})

    def test_travels_between_floor_and_ceiling_requires_a_real_floor_to_ceiling_run(self):
        body_low = [100.0, 90.0, 95.0, 105.0, 110.0]
        body_high = [101.0, 91.0, 96.0, 95.0, 111.0]
        # origin is the lowest body price and endpoint the highest -> real LEG
        self.assertTrue(travels_between_floor_and_ceiling(body_low, body_high, 1, 4, True))
        # a lower low sits between the origin and the endpoint -> not a floor-to-ceiling run
        self.assertFalse(travels_between_floor_and_ceiling(body_low, body_high, 1, 3, True))


class LegSelectionTests(unittest.TestCase):
    def test_no_candle_count_limit_and_scan_stops_at_the_first_match(self):
        df = flat_frame(400, {40: (98.0, 100.0, 95.0, 97.0), 60: (104.0, 105.0, 103.0, 104.5)})
        leg = detect_ltf_leg(df, "BULLISH")
        self.assertTrue(leg["valid"])
        self.assertEqual((leg["start_index"], leg["end_index"]), (40, 60))
        self.assertEqual(leg["scan_lookback"], 400)
        self.assertEqual(leg["search_scope"], "ALL_AVAILABLE_CLOSED_CANDLES")
        self.assertEqual(leg["checked_endpoints"], 1)  # newest endpoint already matched

    def test_newest_floor_to_ceiling_leg_wins_over_older_ones(self):
        df = flat_frame(200, {30: (98.0, 100.0, 97.0, 98.0), 50: (104.0, 105.0, 103.0, 104.5),
                              150: (96.0, 100.0, 95.0, 95.5), 170: (105.0, 107.0, 104.0, 106.0)})
        leg = detect_ltf_leg(df, "BULLISH")
        self.assertTrue(leg["valid"], leg)
        self.assertEqual((leg["start_index"], leg["end_index"]), (150, 170))

    def test_leg_between_floor_and_ceiling_is_required(self):
        # The newest ceiling is 20, but the only origin is 5 and bar 10 dips
        # lower in between, so 5->20 is not a floor-to-ceiling move.
        df = flat_frame(60, {5: (98.0, 100.0, 95.0, 97.0), 10: (98.0, 100.0, 90.0, 92.0),
                               20: (104.0, 105.0, 103.0, 104.5), 30: (98.0, 100.0, 85.0, 90.0),
                               40: (106.0, 107.0, 105.0, 106.5)})
        leg = detect_ltf_leg(df, "BULLISH")
        self.assertTrue(leg["valid"])
        # 30 -> 40 is the newest genuine floor-to-ceiling move.
        self.assertEqual((leg["start_index"], leg["end_index"]), (30, 40))
        self.assertGreaterEqual(leg["confirmed_origin_candidates_checked"], 1)

    def test_bearish_leg_mirrors_ceiling_to_floor(self):
        df = flat_frame(80, {20: (102.0, 104.0, 101.0, 103.0), 40: (95.0, 97.0, 94.0, 95.5)})
        leg = detect_ltf_leg(df, "BEARISH")
        self.assertTrue(leg["valid"])
        self.assertEqual((leg["start_index"], leg["end_index"]), (20, 40))
        self.assertEqual(leg["leg_open"], 103.0)
        self.assertEqual(leg["leg_close"], 95.0)
        self.assertEqual(leg["leg_type"], "PRICE_CEILING_TO_PRICE_FLOOR")

    def test_detect_all_legs_returns_every_leg_for_technicalview(self):
        df = flat_frame(200, {30: (98.0, 100.0, 97.0, 98.0), 50: (104.0, 105.0, 103.0, 104.5),
                              150: (96.0, 100.0, 95.0, 95.5), 170: (105.0, 107.0, 104.0, 106.0)})
        result = detect_all_legs(df, "BULLISH")
        pairs = [(item["start_index"], item["end_index"]) for item in result["legs"]]
        self.assertIn((150, 170), pairs)
        self.assertIn((30, 50), pairs)
        self.assertEqual(pairs[0], (150, 170), "newest leg must come first")
        self.assertGreaterEqual(len(pairs), 2)

    def test_unavailable_htf_direction_cannot_create_a_leg(self):
        df = flat_frame(80, {20: (98.0, 100.0, 95.0, 97.0), 40: (104.0, 105.0, 103.0, 104.5)})
        leg = detect_ltf_leg(df, "UNAVAILABLE")
        self.assertFalse(leg["valid"])
        self.assertEqual(leg["reason"], "htf_direction_unavailable")


class LegFibonacciTests(unittest.TestCase):
    def test_fibonacci_follows_htf_direction_and_leg_anchors(self):
        df = flat_frame(120, {20: (98.0, 100.0, 95.0, 97.0), 40: (104.0, 105.0, 103.0, 104.5)})
        leg = detect_ltf_leg(df, "BULLISH")
        chart = build_leg_fibonacci_chart(leg, "BULLISH")
        self.assertEqual(chart["anchor"]["start_index"], leg["start_index"])
        self.assertEqual(chart["anchor"]["end_index"], leg["end_index"])
        prices = {item["level"]: item["price"] for item in chart["levels"]}
        self.assertAlmostEqual(prices[100.0], leg["leg_open"])   # 100% at the LEG start (price floor)
        self.assertAlmostEqual(prices[0.0], leg["leg_close"])    # 0% at the LEG end (price ceiling)
        with self.assertRaisesRegex(ValueError, "MUST_MATCH_HTF_AND_LEG"):
            build_leg_fibonacci_chart(leg, "BEARISH")

    def test_golden_fibonacci_band_is_the_61_8_to_78_6_zone(self):
        rows = [candle(100.5, 100.8, 100.2, 100.5, i) for i in range(120)]
        rows[20] = candle(100.2, 101.0, 99.0, 100.0, 20)     # price floor, body low 100
        rows[40] = candle(199.0, 202.0, 198.0, 200.0, 40)     # price ceiling, body high 200
        df = pd.DataFrame(rows)
        leg = detect_ltf_leg(df, "BULLISH")
        self.assertTrue(leg["valid"], leg)
        self.assertEqual((leg["leg_open"], leg["leg_close"]), (100.0, 200.0))
        chart = build_leg_fibonacci_chart(leg, "BULLISH")
        band = golden_fibonacci_band(chart["levels"])
        # Retracement pocket measured from the LEG end (200): 200-61.8 / 200-78.6.
        self.assertAlmostEqual(band["low"], 121.4)
        self.assertAlmostEqual(band["high"], 138.2)
        self.assertEqual(band["levels"], [61.8, 78.6])


class AlirezaChartViewportTests(unittest.TestCase):
    def test_request_defaults_to_seventy_candles(self):
        from signalo.strategies.alirezastrategy.core import StrategyRequest
        self.assertEqual(StrategyRequest().chart_candles, 70)

    def test_chart_is_rendered_with_exactly_the_newest_seventy_candles(self):
        from signalo.strategies.alirezastrategy.core import StrategyService
        df = flat_frame(200, {190: (98.0, 100.0, 95.0, 97.0), 194: (104.0, 105.0, 103.0, 104.5)})
        leg = detect_ltf_leg(df, "BULLISH")
        leg.update({"c1": {"index": leg["start_index"], "timestamp": "2026-01-01T00:00:00Z"},
                    "c2": {"index": leg["end_index"], "timestamp": "2026-01-01T01:00:00Z"}})
        report = {
            "symbol": "TESTUSDT", "timeframe": "4h", "higher_timeframe": "12h",
            "trend": "BULLISH", "direction": "LONG", "status": "READY", "setup_state": "VALIDATED",
            "no_leg_found": False, "leg": leg, "leg_search": {}, "leg_anchor_validation": {"valid": True},
            "leg_qualification": {"qualifies": True, "contacts": []}, "advisory_warnings": [],
            "fibonacci": build_leg_fibonacci_chart(leg, "BULLISH"),
            "fibonacci_for_chart": build_leg_fibonacci_chart(leg, "BULLISH"),
            "fibonacci_preview": None, "order_block": None, "targets": [], "risk_level": "LOW",
            "leverage": 1, "stop_loss": None, "atr": 1.0,
        }
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "chart.png"
            out = StrategyService._render_chart(df, report, target, display_candles=70)
            self.assertTrue(Path(out).exists())
            self.assertGreater(Path(out).stat().st_size, 10_000)

    def test_chart_candles_validation_window(self):
        from signalo.strategies.alirezastrategy.core import StrategyService, StrategyRequest
        service = StrategyService()
        with self.assertRaises(ValueError):
            service.analyze(StrategyRequest(symbol="TESTUSDT", timeframe="4h", chart_candles=14))
        with self.assertRaises(ValueError):
            service.analyze(StrategyRequest(symbol="TESTUSDT", timeframe="4h", chart_candles=301))
        self.assertEqual(StrategyRequest(symbol="TESTUSDT", timeframe="4h").chart_candles, 70)

    def test_end_to_end_analysis_reports_seventy_rendered_candles(self):
        from signalo.strategies.alirezastrategy.core import StrategyService, StrategyRequest
        rows = [candle(100.5, 100.8, 100.2, 100.5, i) for i in range(240)]
        rows[20] = candle(100.2, 101.0, 99.0, 100.0, 20)
        rows[40] = candle(199.0, 202.0, 198.0, 200.0, 40)
        rows[220] = candle(150.0, 152.0, 149.0, 150.0, 220)
        rows[234] = candle(199.0, 202.0, 198.0, 200.0, 234)
        df = pd.DataFrame(rows)
        with tempfile.TemporaryDirectory() as tmp:
            csv_path = Path(tmp) / "TESTUSDT_4h.csv"
            df.to_csv(csv_path, index=False)
            report = StrategyService().analyze(StrategyRequest(
                symbol="TESTUSDT", timeframe="4h", raw_csv=str(csv_path),
                save_data=False, save_chart=True, chart_candles=70,
                output_dir=tmp, use_ml=False, use_news=False))
            self.assertEqual(report["chart_candles_rendered"], 70)
            self.assertEqual(report["leg_search"]["candle_count_limit_removed"], True)
            self.assertEqual(report["leg_search"]["scan_direction"], "NEWEST_CANDLE_BACKWARDS_STOP_AT_FIRST_MATCH")
            self.assertTrue(Path(report["chart_path"]).exists())
            self.assertEqual(report["golden_fib_levels"], [61.8, 78.6])


if __name__ == "__main__":
    unittest.main()