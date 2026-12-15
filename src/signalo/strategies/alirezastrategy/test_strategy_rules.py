from __future__ import annotations

import unittest
from unittest.mock import patch
import pandas as pd

try:
    from . import strategy_rules as strategy_rules_module
    from .core import StrategyService
    from .strategy_rules import (
        build_rule_setup,
        calculate_entry_risk,
        calculate_fibonacci,
        calculate_rr_levels,
        closed_candles_only,
        detect_custom_order_block,
        detect_active_custom_order_block,
        detect_ltf_leg,
        find_junction_candle,
        invalidate_setup,
        is_spinning_top,
        manage_trade,
        validate_timeframe_relationship,
    )
except ImportError:
    import strategy_rules as strategy_rules_module
    from core import StrategyService
    from strategy_rules import (
        build_rule_setup,
        calculate_entry_risk,
        calculate_fibonacci,
        calculate_rr_levels,
        closed_candles_only,
        detect_custom_order_block,
        detect_active_custom_order_block,
        detect_ltf_leg,
        find_junction_candle,
        invalidate_setup,
        is_spinning_top,
        manage_trade,
        validate_timeframe_relationship,
    )


class StrategyRulesTests(unittest.TestCase):
    def candle(self, o, h, l, c, ts="2026-01-01T00:00:00Z"):
        return {"open_time": ts, "open": o, "high": h, "low": l, "close": c, "volume": 1.0}

    def bullish_swing(self, pivot=32, end=37, n=40):
        rows = [self.candle(100, 100.2, 99.8, 100, f"2026-01-01T00:{i:02d}:00Z") for i in range(n)]
        rows[pivot - 2] = self.candle(100, 101, 99, 100, f"2026-01-01T00:{pivot-2:02d}:00Z")
        rows[pivot - 1] = self.candle(100, 101, 99, 100, f"2026-01-01T00:{pivot-1:02d}:00Z")
        rows[pivot] = self.candle(98, 100, 95, 97, f"2026-01-01T00:{pivot:02d}:00Z")
        rows[pivot + 1] = self.candle(97, 100, 96, 99, f"2026-01-01T00:{pivot+1:02d}:00Z")
        rows[pivot + 2] = self.candle(99, 101, 97, 100, f"2026-01-01T00:{pivot+2:02d}:00Z")
        rows[end] = self.candle(104, 105, 103, 104.5, f"2026-01-01T00:{end:02d}:00Z")
        return pd.DataFrame(rows)

    def test_core_structure_pivots_use_body_extremes_not_wick_spikes(self):
        rows = [self.candle(100.0, 100.2, 99.8, 100.0, f"2026-01-01T00:{i:02d}:00Z") for i in range(12)]
        rows[5] = self.candle(100.0, 150.0, 50.0, 100.0, "2026-01-01T00:05:00Z")
        rows[7] = self.candle(100.0, 120.0, 90.0, 105.0, "2026-01-01T00:07:00Z")
        pivots = StrategyService._pivots(pd.DataFrame(rows), 2, 2)
        highs = [item["price"] for item in pivots["swing_highs"]]
        self.assertIn(105.0, highs)
        self.assertNotIn(150.0, highs)

    def test_newest_leg_wins_even_when_the_interaction_gate_fails(self):
        # The newest floor-to-ceiling move must never be replaced by an older
        # one just because it did not touch a pre-existing market reference.
        df = self.bullish_swing(pivot=35, end=45, n=60)
        df.loc[50, ["open", "high", "low", "close"]] = [104, 107, 104, 106]

        def never_qualifies(_df, leg, config=None):
            return {"qualifies": False, "status": "UNQUALIFIED",
                    "reason": "no_prior_reference_contact", "contacts": []}

        with patch.object(strategy_rules_module, "qualify_leg_interaction", side_effect=never_qualifies):
            leg = detect_ltf_leg(df, "BULLISH", require_interaction=True)
        self.assertTrue(leg["valid"])
        # 35 -> 50 is a choppy move rejected by the directionality gate, so the
        # newest leg that passes every rule is 35 -> 45.
        self.assertEqual(leg["end_index"], 45)
        self.assertEqual(leg["start_index"], 35)
        self.assertTrue(leg["interaction_advisory_only"])
        self.assertFalse(leg["interaction_qualification"]["qualifies"])
        self.assertIn("leg_did_not_touch_a_pre_existing_market_reference", leg["advisory_warnings"])

    def bearish_swing(self, pivot=32, end=37, n=40):
        rows = [self.candle(100, 100.2, 99.8, 100, f"2026-01-01T00:{i:02d}:00Z") for i in range(n)]
        rows[pivot - 2] = self.candle(100, 101, 99, 100, f"2026-01-01T00:{pivot-2:02d}:00Z")
        rows[pivot - 1] = self.candle(100, 101, 99, 100, f"2026-01-01T00:{pivot-1:02d}:00Z")
        rows[pivot] = self.candle(103, 105, 100, 102, f"2026-01-01T00:{pivot:02d}:00Z")
        rows[pivot + 1] = self.candle(102, 104, 99, 100, f"2026-01-01T00:{pivot+1:02d}:00Z")
        rows[pivot + 2] = self.candle(100, 103, 99.5, 101, f"2026-01-01T00:{pivot+2:02d}:00Z")
        rows[end] = self.candle(96, 97, 95, 95.5, f"2026-01-01T00:{end:02d}:00Z")
        return pd.DataFrame(rows)

    def test_closed_candles_only_excludes_currently_forming_bar(self):
        df = pd.DataFrame([
            self.candle(100, 102, 99, 101, "2026-01-01T00:00:00Z"),
            self.candle(101, 104, 100, 103, "2026-01-01T00:30:00Z"),
        ])
        result = closed_candles_only(df, "1h", now="2026-01-01T01:00:00Z")
        self.assertEqual(len(result), 1)
        self.assertEqual(result.iloc[0]["open_time"], pd.Timestamp("2026-01-01T00:00:00Z"))
        self.assertEqual(result.attrs["excluded_unclosed_candles"], 1)

    def test_timeframe_relationship(self):
        self.assertTrue(validate_timeframe_relationship("15m", "30m")["valid"])
        self.assertTrue(validate_timeframe_relationship("15m", "1h")["valid"])
        self.assertFalse(validate_timeframe_relationship("15m", "1d")["valid"])
        self.assertFalse(validate_timeframe_relationship("1h", "15m")["valid"])

    def test_structural_leg_uses_confirmed_swing_low_to_confirmed_swing_high(self):
        leg = detect_ltf_leg(self.bullish_swing(), "BULLISH")
        self.assertTrue(leg["valid"])
        self.assertEqual(leg["leg_type"], "PRICE_FLOOR_TO_PRICE_CEILING")
        self.assertEqual(leg["start_label"], "PRICE FLOOR (SWING LOW)")
        self.assertEqual(leg["end_label"], "PRICE CEILING (SWING HIGH)")
        self.assertTrue(leg["moved_between_price_floor_and_ceiling"])
        self.assertEqual(leg["search_scope"], "ALL_AVAILABLE_CLOSED_CANDLES")
        self.assertEqual(leg["c1"]["index"], 32)
        self.assertEqual(leg["c2"]["index"], 37)
        self.assertEqual(leg["leg_open"], 97.0)
        self.assertEqual(leg["leg_close"], 104.5)
        self.assertEqual(leg["leg_low"], 97.0)
        self.assertEqual(leg["leg_high"], 104.5)
        self.assertEqual(leg["anchor_basis"], "BODY_TO_BODY")
        self.assertEqual(leg["endpoint_confirmation"], "BODY_PIVOT_CONFIRMED_BY_CLOSED_NEIGHBOURS")
        self.assertEqual(leg["pivot_right"], 2)

    def test_bearish_leg_mirrors_confirmed_swing_high_to_confirmed_swing_low(self):
        leg = detect_ltf_leg(self.bearish_swing(), "BEARISH")
        self.assertTrue(leg["valid"])
        self.assertEqual(leg["start_label"], "PRICE CEILING (SWING HIGH)")
        self.assertEqual(leg["end_label"], "PRICE FLOOR (SWING LOW)")
        self.assertEqual(leg["leg_type"], "PRICE_CEILING_TO_PRICE_FLOOR")
        self.assertEqual(leg["leg_open"], 103.0)
        self.assertEqual(leg["leg_close"], 95.5)
        self.assertEqual(leg["anchor_basis"], "BODY_TO_BODY")

    def test_candle_count_limit_is_removed(self):
        # A LEG that ends 28 bars before the newest candle used to be invisible
        # because the search only looked at the last 10 then 25 candles.
        df = self.bullish_swing(pivot=8, end=12, n=40)
        leg = detect_ltf_leg(df, "BULLISH")
        self.assertTrue(leg["valid"])
        self.assertEqual(leg["c2"]["index"], 12)
        self.assertEqual(leg["scan_lookback"], len(df))
        self.assertEqual(leg["requested_search_windows"], [])
        self.assertEqual(leg["search_windows_tried"], [])
        self.assertTrue(leg["candle_count_limit_removed"])

    def test_newest_leg_between_floor_and_ceiling_is_selected_and_scan_stops(self):
        df = self.bullish_swing(pivot=16, end=20, n=40)
        # A newer, deeper floor (index 30) invalidates the older origin at 16 for
        # the newest ceiling at 34, so the newest qualifying pair must win.
        df.loc[30, ["open", "high", "low", "close"]] = [98, 100, 95, 96]
        df.loc[34, ["open", "high", "low", "close"]] = [104, 105, 103, 104.5]
        leg = detect_ltf_leg(df, "BULLISH")
        self.assertTrue(leg["valid"])
        self.assertEqual((leg["start_index"], leg["end_index"]), (30, 34))
        self.assertGreaterEqual(leg["confirmed_origin_candidates_checked"], 1)
        self.assertIn(
            leg["selection_priority"],
            {
                "LARGEST_FLOOR_TO_CEILING_LEG_IN_VIEWPORT_CONTAINING_LATEST_CLOSED_PRICE",
                "NEWEST_FLOOR_TO_CEILING_LEG_CONTAINING_LATEST_CLOSED_PRICE",
            },
        )

    def test_leg_rejects_displacement_below_configured_atr_gate(self):
        leg = detect_ltf_leg(self.bullish_swing(), "BULLISH", config={"leg_min_atr_mult": 100})
        self.assertFalse(leg["valid"])
        self.assertEqual(leg["reason"], "leg_below_minimum_atr_displacement")
        self.assertGreater(leg["rejected_small_candidates"], 0)

    def test_confirmed_local_swing_does_not_require_25_bar_breakout(self):
        df = self.bullish_swing()
        df.loc[14, ["open", "high", "low", "close"]] = [100, 106, 99, 101]
        leg = detect_ltf_leg(df, "BULLISH", config={"leg_min_atr_mult": 0, "leg_breakout_lookback": 25})
        self.assertTrue(leg["valid"])
        self.assertEqual(leg["end_label"], "PRICE CEILING (SWING HIGH)")
        self.assertEqual(leg["c2"]["index"], 37)

    def test_high_without_two_right_confirmation_bars_is_only_potential_leg(self):
        df = self.bullish_swing(end=39, n=40)
        for idx, high in ((35, 102), (36, 103), (37, 104), (38, 104.5)):
            df.loc[idx, ["open", "high", "low", "close"]] = [100, high + 0.2, 99.8, high]
        df.loc[39, ["open", "high", "low", "close"]] = [104, 105.2, 103.8, 105]
        leg = detect_ltf_leg(df, "BULLISH")
        self.assertFalse(leg["valid"])
        self.assertEqual(leg["reason"], "waiting_for_post_extreme_swing_confirmation")
        self.assertIn("POTENTIAL", leg["status_label"])
        self.assertEqual(leg["potential_leg"]["end_label"], "POTENTIAL PRICE CEILING")
        self.assertEqual(leg["potential_leg"]["confirmation_bars_remaining"], 2)

    def test_leg_can_require_stronger_predominantly_directional_close_path(self):
        rows = [self.candle(100, 100.2, 99.8, 100, f"2026-01-01T00:{i:02d}:00Z") for i in range(60)]
        rows[30] = self.candle(98, 100, 95, 97, "2026-01-01T00:30:00Z")
        # Choppy close-to-close path: net progress is positive but the path is
        # mostly noise, so a configured directionality floor must reject it.
        for k, idx in enumerate(range(31, 40)):
            close = 99.0 if k % 2 == 0 else 97.0
            rows[idx] = self.candle(close, close + 0.2, close - 0.2, close, f"2026-01-01T00:{idx:02d}:00Z")
        rows[40] = self.candle(100, 105, 100, 104.5, "2026-01-01T00:40:00Z")
        df = pd.DataFrame(rows)
        permissive = {"leg_min_directionality_ratio": 0.0, "leg_min_atr_mult": 0.0,
                      "leg_min_reversal_pct": 0.0, "leg_min_duration_bars": 2,
                      "leg_min_directional_candle_ratio": 0.0}
        self.assertTrue(detect_ltf_leg(df, "BULLISH", config=permissive)["valid"])
        leg = detect_ltf_leg(df, "BULLISH", config={**permissive, "leg_min_directionality_ratio": 0.5})
        self.assertFalse(leg["valid"])
        self.assertEqual(leg["reason"], "leg_not_predominantly_directional")
        self.assertGreater(leg["rejected_directionality_candidates"], 0)

    def test_missing_htf_direction_cannot_create_leg(self):
        leg = detect_ltf_leg(self.bullish_swing(), "UNAVAILABLE")
        self.assertFalse(leg["valid"])
        self.assertEqual(leg["reason"], "htf_direction_unavailable")

    def test_order_block_search_remains_independent_in_last_50_candles(self):
        rows = [self.candle(100, 101, 99, 100, f"2026-01-01T00:{i:02d}:00Z") for i in range(60)]
        rows[10] = self.candle(100, 106, 94, 101, "2026-01-01T00:10:00Z")
        rows[11] = self.candle(101, 104, 100, 103, "2026-01-01T00:11:00Z")
        rows[12] = self.candle(103, 106, 102, 105, "2026-01-01T00:12:00Z")
        ob = detect_custom_order_block(pd.DataFrame(rows), None, lookback=50)
        self.assertIsNotNone(ob)
        self.assertEqual(ob["index"], 10)
        self.assertEqual(ob["search_window"], 50)

    def test_active_order_block_display_searches_beyond_last_50_without_changing_setup_detector(self):
        times = [(pd.Timestamp("2026-01-01T00:00:00Z") + pd.Timedelta(minutes=i)).isoformat() for i in range(120)]
        rows = [self.candle(100, 101, 99, 100, times[i]) for i in range(120)]
        rows[10] = self.candle(100, 106, 94, 101, times[10])
        rows[11] = self.candle(101, 104, 100, 103, times[11])
        rows[12] = self.candle(103, 106, 102, 105, times[12])
        df = pd.DataFrame(rows)
        self.assertIsNone(detect_custom_order_block(df, None, lookback=50))
        ob = detect_active_custom_order_block(df, lookback=120)
        self.assertIsNotNone(ob)
        self.assertEqual(ob["index"], 10)
        self.assertTrue(ob["active"])
        self.assertEqual(ob["search_window"], 120)

    def test_unattached_order_block_does_not_inflate_selected_leg_risk(self):
        df = self.bullish_swing()
        detached_ob = {
            "type": "CUSTOM_OB_LTF_SPINNING_TOP", "label": "CUSTOM OB / LTF SPINNING TOP",
            "index": 10, "timestamp": str(df.iloc[10]["open_time"]), "low": 96.0, "high": 102.0,
            "associated_leg_indices": [10, 11],
        }
        with patch.object(strategy_rules_module, "detect_htf_trend", return_value={"trend": "BULLISH", "direction": "BULLISH"}), \
             patch.object(strategy_rules_module, "detect_custom_order_block", return_value=detached_ob):
            setup = build_rule_setup(df, "CAKEUSDT", "4h", "1h", df)
        self.assertTrue(setup["valid"])
        self.assertEqual((setup["leg"]["c1"]["index"], setup["leg"]["c2"]["index"]), (32, 37))
        self.assertFalse(setup["custom_ob"]["matches_selected_leg"])
        self.assertEqual(setup["custom_ob_status"], "FOUND_UNATTACHED_IN_LAST_50_LTF_CANDLES")
        self.assertTrue(all(not level["ob_overlap"] for level in setup["fibonacci"]))
        self.assertAlmostEqual(setup["entry_risk_total"], 0.015)

    def test_order_block_inside_selected_leg_can_adjust_overlapping_fib_risk(self):
        df = self.bullish_swing()
        df.loc[34, ["open", "high", "low", "close"]] = [99, 101, 97, 100]
        df.loc[35, ["open", "high", "low", "close"]] = [100, 102, 99, 101]
        attached_ob = {
            "type": "CUSTOM_OB_LTF_SPINNING_TOP", "label": "CUSTOM OB / LTF SPINNING TOP",
            "index": 33, "timestamp": str(df.iloc[33]["open_time"]), "low": 99.5, "high": 101.0,
            "associated_leg_indices": [34, 35],
        }
        with patch.object(strategy_rules_module, "detect_htf_trend", return_value={"trend": "BULLISH", "direction": "BULLISH"}), \
             patch.object(strategy_rules_module, "detect_custom_order_block", return_value=attached_ob):
            setup = build_rule_setup(df, "CAKEUSDT", "4h", "1h", df)
        self.assertTrue(setup["custom_ob"]["matches_selected_leg"])
        self.assertEqual(sum(bool(item["ob_overlap"]) for item in setup["fibonacci"]), 2)
        self.assertAlmostEqual(setup["entry_risk_total"], 0.025)

    def test_fibonacci_uses_structural_anchor_prices(self):
        fib = calculate_fibonacci(95, 105)
        self.assertAlmostEqual(fib[0]["price"], 100.0)
        self.assertAlmostEqual(fib[1]["price"], 98.82)
        self.assertAlmostEqual(fib[2]["price"], 97.14)

    def test_spinning_top_edges_and_junction(self):
        good = pd.Series(self.candle(100, 106, 94, 101))
        self.assertTrue(is_spinning_top(good))
        large_body = pd.Series(self.candle(100, 106, 94, 105))
        self.assertFalse(is_spinning_top(large_body))
        zero_range = pd.Series(self.candle(100, 100, 100, 100))
        self.assertFalse(is_spinning_top(zero_range))
        df = pd.DataFrame([self.candle(100, 102, 98, 100), good.to_dict(), self.candle(101, 104, 100, 103)])
        junction = find_junction_candle(df, 1, 2)
        self.assertEqual(junction["index"], 0)
        self.assertTrue(junction["ambiguous_consecutive_pair"])

    def test_risk_overlap_totals(self):
        for overlaps, expected in [(0, .015), (1, .020), (2, .025), (3, .030)]:
            levels = [{"level": x, "price": 100 + x, "direction": "BULLISH", "ob_overlap": x < overlaps} for x in range(3)]
            self.assertAlmostEqual(sum(x["risk_fraction"] for x in calculate_entry_risk(levels)), expected)

    def test_rr_average_entry_and_management(self):
        self.assertEqual(calculate_rr_levels(105, 100, "BULLISH"), {"R": 5.0, "one_R": 110.0, "two_R": 115.0})
        entries = [{"active": True, "price": 105, "position_size": 1}, {"active": True, "price": 110, "position_size": 1}]
        result = manage_trade("BULLISH", entries, 100, 115, "setup")
        self.assertEqual(result["action"], "RISK_FREE")
        self.assertEqual(result["new_stop_loss"], 107.5)
        result = manage_trade("BULLISH", entries, 100, 122.5, "setup")
        self.assertEqual(result["action"], "CLOSE_POSITION")

    def test_invalidation_cancels_pending_orders(self):
        setup = {"setup_id": "x", "direction": "BULLISH", "leg_open": 100, "filled_entries": [], "setup_state": "VALIDATED", "orders": [{"setup_id": "x", "status": "PENDING"}]}
        result = invalidate_setup(setup, 99)
        self.assertEqual(result["setup_state"], "INVALIDATED")
        self.assertEqual(result["orders"][0]["status"], "CANCELLED")


if __name__ == "__main__":
    unittest.main()
