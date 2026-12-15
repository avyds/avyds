"""Regression tests for the five AlirezaStrategy leg / Fibonacci rules.

Rule 3: only a leg that really travelled between a floor and a ceiling counts.
Rule 4: among such legs that contain the current price, prefer the largest
        displacement leg whose origin is inside the chart viewport
        (leg_selection_mode=largest_in_viewport); legacy "newest" still works.
Rule 5: Fibonacci runs start->end in the HTF direction, golden zone 61.8-78.6.
"""
from __future__ import annotations

import unittest

import numpy as np
import pandas as pd

from signalo.strategies.alirezastrategy.leg_definition import confirmed_price_extremes, detect_latest_leg, travels_between_floor_and_ceiling
from signalo.strategies.alirezastrategy.strategy_rules import (
    FIB_RETRACEMENT_LEVELS, build_leg_fibonacci_chart, calculate_fibonacci,
    detect_ltf_leg, golden_fibonacci_band,
)

NO_GATES = {"leg_min_atr_mult": 0.0, "leg_min_directionality_ratio": 0.0,
            "leg_min_reversal_pct": 0.0, "leg_min_duration_bars": 2}


def frame(bodies):
    """bodies: list of (open, close); wicks hug the body."""
    rows = []
    for i, (o, c) in enumerate(bodies):
        rows.append({"open_time": pd.Timestamp("2026-01-01", tz="UTC") + pd.Timedelta(hours=4 * i),
                     "open": o, "high": max(o, c) + 0.05, "low": min(o, c) - 0.05, "close": c, "volume": 1.0})
    return pd.DataFrame(rows)


class LegSelectionRuleTests(unittest.TestCase):
    def test_move_that_did_not_travel_between_floor_and_ceiling_is_not_the_leg(self):
        # floor A (100) at 20, a LOWER floor B (95) at 30, ceiling C (120) at 40.
        # A->C is leg-shaped but price went below A on the way: not a leg.
        b = [(110.0, 110.0)] * 60
        b[20] = (101.0, 100.0); b[30] = (96.0, 95.0); b[40] = (119.0, 120.0)
        for i in (21, 22):
            b[i] = (104.0, 105.0)
        for i in (31, 32, 38, 39, 41, 42):
            b[i] = (105.0, 106.0) if i != 41 and i != 42 else (110.0, 112.0)
        # latest close must sit inside the candidate ranges
        b[-1] = (110.0, 110.0)
        df = frame(b)
        leg = detect_latest_leg(df, "BULLISH", NO_GATES)
        self.assertTrue(leg["valid"])
        body_low = df[["open", "close"]].min(axis=1).to_numpy()
        body_high = df[["open", "close"]].max(axis=1).to_numpy()
        self.assertTrue(travels_between_floor_and_ceiling(body_low, body_high, leg["start_index"], leg["end_index"], True))
        self.assertNotEqual(leg["start_index"], 20)

    def test_price_inside_golden_zone_still_selects_the_leg(self):
        # leg 100 -> 200, price retraced to 130 (= 70% retracement, inside 61.8-78.6).
        b = [(150.0, 150.0)] * 80
        b[20] = (101.0, 100.0); b[21] = (110.0, 112.0); b[22] = (120.0, 125.0)
        b[40] = (199.0, 200.0); b[41] = (190.0, 185.0); b[42] = (170.0, 160.0)
        for i in range(43, 80):
            b[i] = (131.0, 130.0)
        df = frame(b)
        leg = detect_ltf_leg(df, "BULLISH", config=NO_GATES)
        self.assertTrue(leg["valid"], leg.get("reason"))
        self.assertEqual((leg["leg_open"], leg["leg_close"]), (100.0, 200.0))
        chart = build_leg_fibonacci_chart(leg, "BULLISH")
        band = golden_fibonacci_band(chart["levels"])
        self.assertAlmostEqual(band["low"], 121.4)
        self.assertAlmostEqual(band["high"], 138.2)
        self.assertTrue(band["low"] <= 130.0 <= band["high"])

    def test_leg_is_dropped_when_price_leaves_its_range(self):
        b = [(150.0, 150.0)] * 80
        b[20] = (101.0, 100.0); b[21] = (110.0, 112.0); b[40] = (199.0, 200.0)
        for i in range(41, 80):
            b[i] = (250.0, 250.0)      # price above the leg's end -> outside
        leg = detect_ltf_leg(frame(b), "BULLISH", config=NO_GATES)
        self.assertFalse(leg["valid"] and leg.get("leg_close") == 200.0)

    def test_no_leg_means_no_leg_no_fibonacci_and_no_chart_preview(self):
        # A rising run whose top is not a confirmed ceiling is not a leg.
        b = [(100.0, 100.0)] * 40
        b[20] = (101.0, 100.0)
        for k, i in enumerate(range(21, 40)):
            b[i] = (100.0 + k, 101.0 + k)
        df = frame(b)
        leg = detect_ltf_leg(df, "BULLISH", config=NO_GATES)
        self.assertFalse(leg["valid"])
        from signalo.strategies.alirezastrategy.core import StrategyService, StrategyRequest
        import tempfile, os
        with tempfile.TemporaryDirectory() as d:
            csv = os.path.join(d, "x.csv"); df.to_csv(csv, index=False)
            rep = StrategyService().analyze(StrategyRequest(
                symbol="TESTUSDT", timeframe="4h", candle_count=len(df), raw_csv=csv, use_ml=False,
                use_news=False, save_data=False, save_chart=False, strategy_config=NO_GATES))
        self.assertTrue(rep["no_leg_found"] or not rep["leg"].get("valid"))
        self.assertEqual(rep["status"], "NO TRADE")
        self.assertFalse(rep["fibonacci_for_chart"])
        self.assertIsNone(rep["fibonacci_preview"])
        self.assertIsNone(rep["golden_fib_zone"])

    def test_chart_golden_zone_edges_equal_trade_entry_levels(self):
        for direction, a, e in (("BULLISH", 100.0, 200.0), ("BEARISH", 200.0, 100.0)):
            from signalo.strategies.alirezastrategy.strategy_rules import calculate_leg_directional_fibonacci
            chart = calculate_leg_directional_fibonacci(a, e, FIB_RETRACEMENT_LEVELS, direction=direction)
            band = golden_fibonacci_band(chart)
            trade = {x["level"]: x["price"] for x in calculate_fibonacci(a, e, (61.8, 78.6), direction=direction)}
            self.assertAlmostEqual(band["low"], min(trade.values()))
            self.assertAlmostEqual(band["high"], max(trade.values()))

    def test_selected_leg_invariants_on_random_walks(self):
        rng = np.random.default_rng(7)
        checked = 0
        for trial in range(300):
            n = int(rng.integers(60, 160))
            steps = rng.normal(0, 1.0, n).cumsum() + 100 + np.sin(np.arange(n) / rng.uniform(4, 12)) * rng.uniform(2, 8)
            opens = np.r_[steps[0], steps[:-1]]
            df = frame(list(zip(opens, steps)))
            for direction in ("BULLISH", "BEARISH"):
                bullish = direction == "BULLISH"
                leg = detect_latest_leg(df, direction, NO_GATES)
                if not leg.get("valid"):
                    continue
                checked += 1
                bl = df[["open", "close"]].min(axis=1).to_numpy()
                bh = df[["open", "close"]].max(axis=1).to_numpy()
                s, e = leg["start_index"], leg["end_index"]
                # rule 3: really travelled between floor and ceiling
                self.assertTrue(travels_between_floor_and_ceiling(bl, bh, s, e, bullish))
                # direction follows HTF
                self.assertEqual(leg["direction"], direction)
                self.assertEqual(leg["end_price"] > leg["start_price"], bullish)
                # rule 4: current price inside the start..end range
                lo, hi = sorted((leg["start_price"], leg["end_price"]))
                last = float(df.close.iloc[-1])
                self.assertTrue(lo - 1e-9 <= last <= hi + 1e-9)
                # no newer pivot-to-pivot leg that also travels floor->ceiling and contains the price
                ex = confirmed_price_extremes(df, 2, 2, "body")
                ends = ex["ceilings"] if bullish else ex["floors"]
                srcs = ex["floors"] if bullish else ex["ceilings"]
                for end in ends:
                    for src in srcs:
                        if src["index"] < end["index"] and travels_between_floor_and_ceiling(bl, bh, src["index"], end["index"], bullish):
                            a = bl[src["index"]] if bullish else bh[src["index"]]
                            z = bh[end["index"]] if bullish else bl[end["index"]]
                            if min(a, z) <= last <= max(a, z) and (end["index"] - src["index"] + 1) >= 2:
                                self.assertLessEqual((end["index"], src["index"]), (e, s) if end["index"] == e else (e, 10**9))
        self.assertGreater(checked, 50)


if __name__ == "__main__":
    unittest.main()
