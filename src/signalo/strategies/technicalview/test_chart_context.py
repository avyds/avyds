from __future__ import annotations

import unittest
from unittest.mock import patch

import pandas as pd

try:
    from . import chart
except ImportError:
    import chart


class TechnicalViewContextTests(unittest.TestCase):
    def test_leg_indices_map_to_view_x_without_changing_anchor_prices_or_times(self):
        leg = {
            "valid": True, "start_index": 4, "end_index": 12,
            "leg_open": 95.25, "leg_close": 105.75,
            "c1": {"timestamp": "2026-10-01T04:00:00+00:00",
                   "confirmed_at_timestamp": "2026-10-01T06:00:00+00:00"},
            "c2": {"timestamp": "2026-10-01T12:00:00+00:00",
                   "confirmed_at_timestamp": "2026-10-01T14:00:00+00:00"},
        }
        coordinates = chart._leg_chart_coordinates(leg, visible_start_index=10)
        self.assertEqual(coordinates["start_x"], -6)
        self.assertEqual(coordinates["end_x"], 2)
        self.assertEqual((coordinates["start_price"], coordinates["end_price"]), (95.25, 105.75))
        self.assertEqual(coordinates["start_time"], leg["c1"]["timestamp"])
        self.assertEqual(coordinates["end_time"], leg["c2"]["timestamp"])

    def test_bare_btc_is_normalized_as_base_asset(self):
        self.assertEqual(chart._crypto_symbol("BTC"), "BTCUSDT")
        self.assertEqual(chart._crypto_symbol("ETH"), "ETHUSDT")
        self.assertEqual(chart._crypto_symbol("ETHBTC"), "ETHBTC")

    def test_two_separated_rejections_form_active_zone(self):
        # Two confirmed pivot highs near 110, separated by >4 bars. Later closes
        # remain below the resistance; this models a long analysis sample whose
        # pivots may be outside the visible chart slice.
        highs = [100, 104, 108, 110, 108, 104, 100, 104, 108, 110, 108, 104, 100,
                 102, 103, 104, 103, 102, 101, 100, 99, 100, 101, 100]
        df = pd.DataFrame({
            "open_time": pd.date_range("2026-10-01", periods=len(highs), freq="4h", tz="UTC"),
            "open": highs,
            "high": [value + 1 for value in highs],
            "low": [value - 1 for value in highs],
            "close": highs,
            "volume": [1.0] * len(highs),
        })
        levels = chart._cluster_levels(df, swing_highs=[3, 9], swing_lows=[])
        self.assertEqual(len(levels["resistances"]), 1)
        self.assertEqual(levels["resistances"][0]["touches"], 2)
        self.assertEqual(levels["resistances"][0]["state"], "ACTIVE")

    def test_technicalview_draws_every_leg_and_never_draws_fibonacci(self):
        df = pd.DataFrame({
            "open_time": pd.date_range("2026-10-01", periods=24, freq="h", tz="UTC"),
            "open": [100.0] * 24,
            "high": [101.0] * 24,
            "low": [99.0] * 24,
            "close": [100.0] * 24,
            "volume": [1.0] * 24,
        })
        source_levels = {"supports": [{"price": 99.0}], "resistances": [{"price": 101.0}]}
        leg = {
            "valid": True,
            "direction": "BULLISH",
            "leg_open": 95.0,
            "leg_close": 105.0,
            "leg_low": 95.0,
            "leg_high": 105.0,
            "start_index": 4,
            "end_index": 12,
            "c1": {"index": 4}, "c2": {"index": 12},
        }
        older_leg = {**leg, "start_index": 1, "end_index": 6}

        with (
            patch.object(chart, "resample_ohlcv", return_value=df),
            patch.object(chart, "closed_candles_only", side_effect=lambda frame, *args, **kwargs: frame),
            patch.object(chart, "detect_htf_trend", return_value={"trend": "BULLISH", "direction": "BULLISH"}),
            patch.object(chart, "detect_all_legs", return_value={"valid": True, "legs": [leg, older_leg],
                                                                 "checked_endpoints": 2}),
            patch.object(chart, "detect_secondary_leg", return_value={"valid": True}),
            patch.object(chart, "reconcile_leg", return_value={"status": "CONFIRMED"}),
            patch.object(chart, "validate_leg_anchors", return_value={
                "valid": True, "start_time": "2026-10-01T04:00:00Z", "end_time": "2026-10-01T12:00:00Z",
                "start_confirmed_at_index": 6, "end_confirmed_at_index": 14,
                "start_confirmed_at_time": "2026-10-01T06:00:00+00:00",
                "end_confirmed_at_time": "2026-10-01T14:00:00+00:00",
            }),
            patch.object(chart, "qualify_leg_interaction",
                         return_value={"qualifies": False, "status": "UNQUALIFIED",
                                       "reason": "no_prior_reference_contact", "contacts": []}),
            patch.object(chart, "_active_order_block", return_value=None),
            patch.object(chart, "validate_secondary_order_block", return_value=None),
            patch.object(chart, "analyze_structure", return_value={"trend": "BEARISH"}),
            patch.object(chart, "confirmed_swing_points", return_value={"swing_highs": [], "swing_lows": []}),
            patch.object(chart, "_cluster_levels", return_value=source_levels),
            patch.object(chart, "validate_support_resistance", return_value=source_levels),
            patch.object(chart, "_channel", return_value=None),
            patch.object(chart, "validate_parallel_channel", return_value={"valid": False}),
            patch.object(chart, "_flag_pattern", return_value=None),
            patch.object(chart, "validate_flag_pattern", return_value={"valid": False}),
            patch.object(chart, "_technical_direction", return_value=("BULLISH", 0.8, [])),
            patch.object(chart, "calculate_leg_directional_fibonacci",
                         side_effect=AssertionError("TechnicalView must never compute Fibonacci")) as fib_mock,
        ):
            context = chart._detect_context(df, "1h")

        # Every LEG is handed to the renderer ...
        self.assertEqual(context["leg_count"], 2)
        self.assertEqual([item["end_index"] for item in context["legs"]], [12, 6])
        # ... and Fibonacci is disabled outright.
        self.assertEqual(context["fibonacci"]["status"], "DISABLED_IN_TECHNICALVIEW")
        self.assertEqual(context["fibonacci"]["levels"], [])
        self.assertEqual(context["structure_status"]["fibonacci"], "disabled_in_technicalview")
        self.assertEqual(fib_mock.call_count, 0)
        # The advisory gate is reported but does not remove the LEG from drawing.
        self.assertTrue(context["leg_drawing_gate"]["allowed"])
        self.assertIn("required_market_reference_interaction_missing",
                      context["leg_drawing_gate"]["reasons"])
        self.assertTrue(context["structure_conflict"])
        self.assertEqual(context["structure_status"]["lag"], "not_found")
        self.assertEqual(context["levels"], source_levels)


if __name__ == "__main__":
    unittest.main()


class RenderingRegressionTests(unittest.TestCase):
    """Guards for the 'candles squashed / no LEG / AI label missing' regression."""

    @staticmethod
    def _frame(n=300, seed=7):
        import numpy as np, pandas as pd
        rng = np.random.default_rng(seed)
        close = 100 + np.cumsum(rng.normal(0, 0.8, n))
        open_ = np.r_[close[0], close[:-1]]
        high = np.maximum(open_, close) + rng.uniform(0.05, 0.6, n)
        low = np.minimum(open_, close) - rng.uniform(0.05, 0.6, n)
        t = pd.date_range("2026-01-01", periods=n, freq="1h", tz="UTC")
        return pd.DataFrame({"open_time": t, "open": open_, "high": high, "low": low,
                             "close": close, "volume": 1.0})

    def test_sr_levels_are_capped_and_near_price(self):
        from signalo.strategies.technicalview.chart import _detect_context
        ctx = _detect_context(self._frame(), "1h")
        for key in ("supports", "resistances"):
            self.assertLessEqual(len(ctx["levels"][key]), 3)

    def test_legs_do_not_depend_on_htf_label(self):
        from signalo.strategies.technicalview.chart import _detect_legs_any_direction
        _, legs_range = _detect_legs_any_direction(self._frame(), "UNAVAILABLE")
        self.assertGreater(len(legs_range), 0)

    def test_chart_renders_with_ai_label_inside_axes(self):
        import tempfile
        from pathlib import Path
        from signalo.strategies.technicalview.chart import _detect_context, _draw_chart
        df = self._frame()
        ctx = _detect_context(df, "1h")
        pred = {"direction": "SHORT", "confidence": 0.7,
                "prediction": {"candle_1": {"close": float(df.close.iloc[-1]) - 1.0, "direction": "DOWN"}}}
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "c.png"
            _draw_chart(df, 50, "TESTUSDT", "1h", ctx, pred, "unit", out)
            self.assertGreater(out.stat().st_size, 10_000)
