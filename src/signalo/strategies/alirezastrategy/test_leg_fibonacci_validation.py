from __future__ import annotations

import unittest

import pandas as pd

from signalo.strategies.alirezastrategy.strategy_rules import (
    FIB_RETRACEMENT_LEVELS,
    build_leg_fibonacci_chart,
    build_provisional_fibonacci_preview,
    calculate_fibonacci,
    calculate_leg_directional_fibonacci,
    confirmed_swing_points,
    detect_ltf_leg,
)
from signalo.strategies.alirezastrategy.core import StrategyService
from signalo.strategies.alirezastrategy.structure_validation import (
    detect_secondary_leg,
    reconcile_leg,
    _rank_leg_candidates,
    validate_leg_anchors,
    validate_parallel_channel,
)


class LegFibonacciValidationTests(unittest.TestCase):
    @staticmethod
    def bullish_frame() -> pd.DataFrame:
        rows = []
        for i in range(40):
            rows.append({
                "open_time": f"2026-01-01T00:{i:02d}:00Z",
                "open": 100.0, "high": 100.2, "low": 99.8, "close": 100.0,
                "volume": 1.0,
            })
        rows[30].update(open=100.0, high=101.0, low=99.0, close=100.0)
        rows[31].update(open=100.0, high=101.0, low=99.0, close=100.0)
        rows[32].update(open=98.0, high=100.0, low=95.0, close=97.0)
        rows[33].update(open=97.0, high=100.0, low=96.0, close=99.0)
        rows[34].update(open=99.0, high=101.0, low=97.0, close=100.0)
        rows[37].update(open=104.0, high=105.0, low=103.0, close=104.5)
        return pd.DataFrame(rows)

    def test_last_bar_equal_body_extreme_is_reported_as_unconfirmed_potential(self):
        # A clear bullish body impulse ends two bars from the right edge; the
        # final bar retests the same body high. Only one right-side bar exists,
        # so the swing must be visible as provisional, never trade-confirmed.
        rows = []
        for i in range(12):
            rows.append({"open_time": f"2026-01-01T00:{i:02d}:00Z", "open": 100.0,
                         "high": 101.0, "low": 99.0, "close": 100.0, "volume": 1.0})
        rows[7].update(open=98.0, high=100.0, low=97.0, close=97.0)  # confirmed source low
        rows[8].update(open=99.0, high=102.0, low=98.0, close=101.0)
        rows[9].update(open=101.0, high=103.0, low=100.0, close=102.0)
        rows[10].update(open=104.0, high=111.0, low=103.0, close=110.0)
        rows[11].update(open=110.0, high=111.0, low=107.0, close=108.0)  # equal body high
        # The ceiling at index 10 has no 2 closed bars after it yet: it is NOT a
        # leg (the strategy must not force one); only a potential is reported.
        result = detect_ltf_leg(pd.DataFrame(rows), "BULLISH")
        self.assertFalse(result["valid"])
        self.assertIsNotNone(result["potential_leg"])
        self.assertEqual(result["potential_leg"]["end_index"], 10)
        self.assertEqual(result["potential_leg"]["confirmation_bars_remaining"], 1)
        self.assertEqual(result["potential_leg"]["reason"], "waiting_for_post_extreme_swing_confirmation")
        # ...unless the caller explicitly opts in to unconfirmed endpoints.
        opted = detect_ltf_leg(pd.DataFrame(rows), "BULLISH", config={"leg_allow_unconfirmed_endpoint": True})
        self.assertTrue(opted["valid"])
        self.assertTrue(opted["active_current_leg"])

    def test_newer_potential_is_preserved_when_older_confirmed_leg_returns_first(self):
        rows = [{"open_time": f"2026-01-01T00:{i:02d}:00Z", "open": 100.0,
                 "high": 101.0, "low": 99.0, "close": 100.0, "volume": 1.0}
                for i in range(20)]
        rows[5].update(open=90.0, high=92.0, low=89.0, close=91.0)   # older confirmed source
        rows[10].update(open=104.0, high=106.0, low=103.0, close=105.0)  # older confirmed endpoint
        rows[16].update(open=95.0, high=97.0, low=94.0, close=96.0)  # recent confirmed source
        rows[19].update(open=105.0, high=111.0, low=104.0, close=110.0)  # latest unconfirmed endpoint
        result = detect_ltf_leg(pd.DataFrame(rows), "BULLISH")
        # The older confirmed leg (90 -> 105) does not contain the latest close
        # (110), and 16 -> 19 has no confirmed ceiling yet: no leg at all.
        self.assertFalse(result["valid"])
        potential = result.get("potential_leg")
        self.assertIsNotNone(potential)
        self.assertEqual((potential["start_index"], potential["end_index"]), (16, 19))
        self.assertEqual(potential["confirmation_bars_remaining"], 2)
        self.assertFalse(potential["valid"])

    def test_leg_ranking_prioritizes_recency_then_longest_bar_span(self):
        candidates = [
            {"start_index": 10, "end_index": 30, "score": 0.99},  # older, much longer
            {"start_index": 25, "end_index": 35, "score": 0.10},  # newer beats older
            {"start_index": 20, "end_index": 35, "score": 0.01},  # same end, longer wins
        ]
        ranked = _rank_leg_candidates(candidates)
        self.assertEqual([(x["start_index"], x["end_index"]) for x in ranked],
                         [(20, 35), (25, 35), (10, 30)])

    def test_reconciliation_selects_matching_endpoint_not_secondary_top_score(self):
        df = self.bullish_frame()
        primary = detect_ltf_leg(df, "BULLISH")
        secondary = detect_secondary_leg(df, "BULLISH")
        # The updated ranking prefers the newest endpoint; consensus still
        # searches the secondary candidate list for the primary's same swing.
        self.assertEqual(secondary["end_index"], primary["end_index"])
        reconciliation = reconcile_leg(primary, secondary)
        self.assertEqual(reconciliation["status"], "CONFIRMED")
        self.assertEqual(reconciliation["matched_candidate"]["end_index"], primary["end_index"])
        self.assertEqual(reconciliation["matched_candidate"]["end_price"], 104.5)

    def test_body_anchor_validator_checks_index_and_exact_ohlc_price(self):
        df = self.bullish_frame()
        leg = detect_ltf_leg(df, "BULLISH")
        valid = validate_leg_anchors(df, leg)
        self.assertTrue(valid["valid"], valid)
        self.assertEqual(valid["anchor_basis"], "BODY_TO_BODY")
        self.assertEqual((valid["start_index"], valid["end_index"]), (32, 37))
        self.assertEqual((valid["start_price"], valid["end_price"]), (97.0, 104.5))
        self.assertEqual((valid["start_confirmed_at_index"], valid["end_confirmed_at_index"]), (34, 39))
        self.assertEqual(leg["c2"]["confirmed_at_timestamp"], "2026-01-01T00:39:00+00:00")

        corrupted = dict(leg, leg_open=96.9)
        rejected = validate_leg_anchors(df, corrupted)
        self.assertFalse(rejected["valid"])
        self.assertEqual(rejected["reason"], "anchor_price_does_not_match_indexed_body")

        corrupted_range = dict(leg, leg_high=105.0)
        rejected_range = validate_leg_anchors(df, corrupted_range)
        self.assertFalse(rejected_range["valid"])
        self.assertEqual(rejected_range["reason"], "leg_body_range_does_not_match_indexed_candles")

    def test_shared_swing_rule_has_deterministic_plateau_and_wick_metadata(self):
        rows = [{"open_time": f"2026-01-01T00:{i:02d}:00Z", "open": 100.0,
                 "high": 100.2, "low": 99.8, "close": 100.0, "volume": 1.0}
                for i in range(10)]
        rows[4].update(close=105.0, high=107.0, low=99.0)
        rows[5].update(close=105.0, high=106.0, low=99.2)
        points = confirmed_swing_points(pd.DataFrame(rows), left=2, right=2)
        equal_highs = [item for item in points["swing_highs"] if item["price"] == 105.0]
        self.assertEqual(len(equal_highs), 1)
        self.assertEqual(equal_highs[0]["index"], 4)
        self.assertEqual(equal_highs[0]["wick_high"], 107.0)
        self.assertEqual(equal_highs[0]["confirmed_at_index"], 6)
        self.assertEqual(equal_highs[0]["confirmed_at_timestamp"], "2026-01-01T00:06:00+00:00")

    def test_leg_detector_rejects_duplicate_unsorted_or_invalid_ohlc(self):
        df = self.bullish_frame()
        duplicate = df.copy()
        duplicate.loc[1, "open_time"] = duplicate.loc[0, "open_time"]
        self.assertEqual(detect_ltf_leg(duplicate, "BULLISH")["reason"], "non_monotonic_or_duplicate_candle_timestamps")

        unsorted = df.iloc[::-1].reset_index(drop=True)
        self.assertEqual(detect_ltf_leg(unsorted, "BULLISH")["reason"], "non_monotonic_or_duplicate_candle_timestamps")

        invalid = df.copy()
        invalid.loc[3, "high"] = float(invalid.loc[3, "close"]) - 1.0
        self.assertEqual(detect_ltf_leg(invalid, "BULLISH")["reason"], "inconsistent_ohlc_range")

    def test_channel_validation_requires_confirmed_swing_touches_from_real_wicks(self):
        rows = []
        for i in range(48):
            center = 100.0 + 0.1 * i
            phase = i % 6
            offset = 0.4 if phase == 2 else -0.4 if phase == 4 else 0.0
            close = center + offset
            high = center + 2.0 if phase == 2 else close + 0.1
            low = center - 2.0 if phase == 4 else close - 0.1
            rows.append({"open_time": f"2026-01-01T00:{i:02d}:00Z", "open": close,
                         "high": high, "low": low, "close": close, "volume": 1.0})
        df = pd.DataFrame(rows)
        validated = validate_parallel_channel(df, {"slope": 0.1, "intercept": 100.0, "spread": 2.0})
        self.assertTrue(validated["valid"], validated)
        self.assertGreaterEqual(validated["upper_touches"], 2)
        self.assertGreaterEqual(validated["lower_touches"], 2)

        flat = df.copy()
        flat["open"] = flat["close"] = 100.0
        flat["high"], flat["low"] = 100.1, 99.9
        rejected = validate_parallel_channel(flat, {"slope": 0.0, "intercept": 100.0, "spread": 2.0})
        self.assertFalse(rejected["valid"])
        self.assertEqual(rejected["reason"], "insufficient_pivot_touches")

    def test_same_direction_but_wrong_endpoint_is_not_consensus(self):
        df = self.bullish_frame()
        primary = detect_ltf_leg(df, "BULLISH")
        wrong_secondary = {
            "valid": True, "direction": "BULLISH", "start_index": 32, "end_index": 34,
            "start_price": 97.0, "end_price": 100.0, "atr": 2.0,
        }
        result = reconcile_leg(primary, wrong_secondary)
        self.assertEqual(result["status"], "MEDIUM")
        self.assertFalse(result["agreement"])

    def test_fibonacci_retracement_uses_signed_body_span(self):
        bullish = calculate_fibonacci(97.0, 104.5)
        self.assertEqual([x["level"] for x in bullish], [50.0, 61.8, 78.6])
        self.assertAlmostEqual(bullish[0]["price"], 100.75)
        self.assertAlmostEqual(bullish[1]["price"], 99.865)
        self.assertAlmostEqual(bullish[2]["price"], 98.605)
        bearish = calculate_fibonacci(103.0, 95.5)
        self.assertAlmostEqual(bearish[0]["price"], 99.25)
        self.assertAlmostEqual(bearish[1]["price"], 100.135)

    def test_provisional_fibonacci_preview_uses_exact_body_anchors_but_is_not_trade_eligible(self):
        potential = {"valid": False, "state": "POTENTIAL", "direction": "BULLISH",
                     "start_index": 496, "end_index": 499, "start_price": 1.0698,
                     "end_price": 1.1990, "confirmation_bars_remaining": 2}
        preview = build_provisional_fibonacci_preview(potential)
        self.assertEqual(preview["status"], "PROVISIONAL_PREVIEW_ONLY")
        self.assertFalse(preview["trade_eligible"])
        self.assertEqual(preview["anchor"], {"start_index": 496, "end_index": 499,
                                             "start_price": 1.0698, "end_price": 1.1990})
        prices = {item["level"]: item["price"] for item in preview["levels"]}
        self.assertEqual(preview["level_orientation"], "0_PERCENT_AT_LEG_END_100_PERCENT_AT_LEG_START")
        self.assertAlmostEqual(prices[100.0], 1.0698)
        self.assertAlmostEqual(prices[0.0], 1.1990)
        self.assertAlmostEqual(prices[50.0], (1.1990 + 1.0698) / 2)
        self.assertTrue(all(item["provisional"] for item in preview["levels"]))
        self.assertIsNone(build_provisional_fibonacci_preview({"valid": True, "state": "CONFIRMED"}))

    def test_chart_levels_match_user_definition_and_follow_htf_direction(self):
        self.assertEqual(FIB_RETRACEMENT_LEVELS, (0.0, 23.6, 38.2, 50.0, 61.8, 78.6, 100.0))
        bullish = calculate_leg_directional_fibonacci(100.0, 200.0, FIB_RETRACEMENT_LEVELS, direction="BULLISH")
        self.assertEqual([x["level"] for x in bullish], list(FIB_RETRACEMENT_LEVELS))
        for actual, expected in zip([x["price"] for x in bullish], [200.0, 176.4, 161.8, 150.0, 138.2, 121.4, 100.0]):
            self.assertAlmostEqual(actual, expected)
        bearish = calculate_leg_directional_fibonacci(200.0, 100.0, FIB_RETRACEMENT_LEVELS, direction="BEARISH")
        for actual, expected in zip([x["price"] for x in bearish], [100.0, 123.6, 138.2, 150.0, 161.8, 178.6, 200.0]):
            self.assertAlmostEqual(actual, expected)

    def test_chart_levels_equal_trade_levels_so_golden_zone_contains_the_entries(self):
        # Chart and trade levels must be the SAME retracement scale.
        for direction, a, b in (("BULLISH", 100.0, 200.0), ("BEARISH", 200.0, 100.0)):
            chart = {x["level"]: x["price"] for x in calculate_leg_directional_fibonacci(a, b, FIB_RETRACEMENT_LEVELS, direction=direction)}
            trade = {x["level"]: x["price"] for x in calculate_fibonacci(a, b, (50.0, 61.8, 78.6), direction=direction)}
            for level, price in trade.items():
                self.assertAlmostEqual(chart[level], price)

    def test_trade_retracement_formula_is_unchanged_by_chart_orientation(self):
        # Trading/risk levels keep the end-to-start retracement contract.
        retracement = calculate_fibonacci(100.0, 200.0, FIB_RETRACEMENT_LEVELS, direction="BULLISH")
        chart = calculate_leg_directional_fibonacci(100.0, 200.0, FIB_RETRACEMENT_LEVELS, direction="BULLISH")
        self.assertEqual(retracement[0], {"level": 0.0, "price": 200.0})
        self.assertEqual(retracement[-1], {"level": 100.0, "price": 100.0})
        self.assertEqual(chart[0], {"level": 0.0, "price": 200.0})
        self.assertEqual(chart[-1], {"level": 100.0, "price": 100.0})

    def test_chart_fibonacci_anchors_equal_exact_start_and_end_of_leg(self):
        df = self.bullish_frame()
        leg = detect_ltf_leg(df, "BULLISH")
        chart = build_leg_fibonacci_chart(leg, "BULLISH")
        self.assertEqual(chart["anchor"]["start_index"], leg["start_index"])
        self.assertEqual(chart["anchor"]["end_index"], leg["end_index"])
        self.assertEqual((chart["anchor"]["start_price"], chart["anchor"]["end_price"]), (97.0, 104.5))
        self.assertEqual(chart["anchor"]["start_confirmed_at_index"], leg["start_confirmed_at_index"])
        self.assertEqual(chart["anchor"]["end_confirmed_at_time"], leg["end_confirmed_at_timestamp"])
        self.assertEqual(chart["level_orientation"], "0_PERCENT_AT_LEG_END_100_PERCENT_AT_LEG_START")
        self.assertEqual(chart["levels"][0], {"level": 0.0, "price": 104.5})
        self.assertEqual(chart["levels"][-1], {"level": 100.0, "price": 97.0})
        with self.assertRaisesRegex(ValueError, "MUST_MATCH_HTF_AND_LEG"):
            build_leg_fibonacci_chart(leg, "BEARISH")

    def test_fibonacci_rejects_invalid_anchor_or_level(self):
        with self.assertRaises(ValueError):
            calculate_fibonacci(100.0, 100.0)
        with self.assertRaises(ValueError):
            calculate_fibonacci(100.0, 110.0, (-0.1,))
        with self.assertRaisesRegex(ValueError, "ANCHOR_ORDER_MISMATCHES_HTF_DIRECTION"):
            calculate_fibonacci(100.0, 110.0, (50.0,), direction="BEARISH")

    def test_legacy_core_helper_uses_confirmed_body_leg_not_current_price(self):
        df = self.bullish_frame()
        result = StrategyService._fib_and_order_block(df, {}, {"side": "LONG"}, 1.0, "1h")
        self.assertEqual(result["status"], "VALIDATED_LEG")
        self.assertEqual(result["anchor"]["source"], "confirmed_swing_body_to_body")
        self.assertEqual((result["anchor"]["a"], result["anchor"]["b"]), (97.0, 104.5))
        self.assertAlmostEqual(result["levels"][0]["price"], 101.635)


if __name__ == "__main__":
    unittest.main()
