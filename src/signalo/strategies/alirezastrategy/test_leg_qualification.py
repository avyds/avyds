import unittest
from unittest.mock import patch

import pandas as pd

try:
    import strategy_rules as strategy_rules_module
    import structure_validation as structure_validation_module
    from strategy_rules import build_rule_setup, qualify_leg_interaction
except ImportError:
    from . import strategy_rules as strategy_rules_module
    from . import structure_validation as structure_validation_module
    from .strategy_rules import build_rule_setup, qualify_leg_interaction


def sample_frame(prior_high=120.0):
    rows = []
    for i in range(40):
        op = close = 100.0
        high, low = 101.0, 99.0
        if i == 2:
            low = 80.0
        if i == 5:
            high = prior_high
        if 10 <= i <= 17:
            close = 100.0 + (i - 10) * 0.6
            op = close - 0.2
            high, low = close + 0.4, close - 0.4
        rows.append({
            "open_time": pd.Timestamp("2026-01-01", tz="UTC") + pd.Timedelta(hours=i),
            "open": op,
            "high": high,
            "low": low,
            "close": close,
            "volume": 1.0,
        })
    return pd.DataFrame(rows)


def test_leg():
    df = sample_frame()
    return {
        "valid": True,
        "direction": "BULLISH",
        "start_index": 10,
        "end_index": 17,
        "start_price": 99.8,
        "end_price": 104.2,
        "leg_open": 99.8,
        "leg_close": 104.2,
        "leg_low": 99.8,
        "leg_high": 104.2,
        "anchor_basis": "BODY_TO_BODY",
        "c1": {"index": 10, "timestamp": str(df.iloc[10].open_time)},
        "c2": {"index": 17, "timestamp": str(df.iloc[17].open_time)},
    }


class LegQualificationTests(unittest.TestCase):
    def test_prior_high_touch_or_break_qualifies(self):
        df = sample_frame(prior_high=103.0)
        result = qualify_leg_interaction(df, test_leg())
        self.assertTrue(result["qualifies"])
        self.assertTrue(any(
            item["reference_type"].startswith("PRIOR_PRICE_HIGH")
            or item["reference_type"] == "SWING_RESISTANCE"
            for item in result["contacts"]
        ))

    def test_order_block_requires_a_later_leg_candle_to_revisit_zone(self):
        df = sample_frame()
        ob = {"index": 8, "low": 102.0, "high": 103.0, "type": "TEST_OB"}
        result = qualify_leg_interaction(df, test_leg(), ob)
        self.assertTrue(result["qualifies"])
        self.assertTrue(any(item["reference_type"] == "ORDER_BLOCK" for item in result["contacts"]))

    def test_leg_without_any_reference_contact_is_unqualified(self):
        df = sample_frame(prior_high=120.0)
        df.loc[0, ["open", "close"]] = [100.0, 110.0]
        df.loc[1, ["open", "close"]] = [100.0, 90.0]
        result = qualify_leg_interaction(df, test_leg())
        self.assertFalse(result["qualifies"])
        self.assertEqual(result["status"], "UNQUALIFIED")
        self.assertEqual(result["contacts"], [])

    def test_build_rule_setup_keeps_entries_and_fibonacci_with_advisory_warning(self):
        df = sample_frame(prior_high=120.0)
        df.loc[0, ["open", "close"]] = [100.0, 110.0]
        df.loc[1, ["open", "close"]] = [100.0, 90.0]
        leg = test_leg()
        leg.update({
            "start_label": "SWING LOW",
            "end_label": "SWING HIGH",
            "leg_type": "CONFIRMED_SWING_TO_SWING",
            "anchor_basis": "BODY_TO_BODY",
            "htf_aligned": True,
            "c1": {"index": 10, "timestamp": str(df.iloc[10].open_time), "open": float(df.iloc[10].open), "high": float(df.iloc[10].high), "low": float(df.iloc[10].low), "close": float(df.iloc[10].close), "body_anchor": 99.8},
            "c2": {"index": 17, "timestamp": str(df.iloc[17].open_time), "open": float(df.iloc[17].open), "high": float(df.iloc[17].high), "low": float(df.iloc[17].low), "close": float(df.iloc[17].close), "body_anchor": 104.2},
        })
        with patch.object(strategy_rules_module, "detect_htf_trend", return_value={"trend": "BULLISH", "direction": "BULLISH"}), \
             patch.object(strategy_rules_module, "detect_ltf_leg", return_value=leg), \
             patch.object(strategy_rules_module, "find_junction_candle", return_value=None), \
             patch.object(strategy_rules_module, "detect_custom_order_block", return_value=None), \
             patch.object(structure_validation_module, "detect_secondary_leg", return_value={"valid": True}), \
             patch.object(structure_validation_module, "reconcile_leg", return_value={"status": "CONFIRMED", "confidence": 1.0}), \
             patch.object(structure_validation_module, "validate_leg_anchors", return_value={"valid": True}):
            setup = build_rule_setup(df, "FETUSDT", "4h", "1h", df)
        # A missing reference contact is advisory: the newest LEG and its
        # Fibonacci/entries stay available and only a warning is recorded.
        self.assertTrue(setup["valid"])
        self.assertEqual(setup["setup_state"], "VALIDATED")
        self.assertIn("leg_did_not_touch_a_pre_existing_market_reference", setup["advisory_warnings"])
        self.assertEqual(len(setup["fibonacci"]), 3)
        self.assertEqual(len(setup["entries"]), 3)

    def test_optional_strict_gates_can_still_block(self):
        df = sample_frame(prior_high=120.0)
        df.loc[0, ["open", "close"]] = [100.0, 110.0]
        df.loc[1, ["open", "close"]] = [100.0, 90.0]
        leg = test_leg()
        leg.update({
            "start_label": "PRICE FLOOR (SWING LOW)",
            "end_label": "PRICE CEILING (SWING HIGH)",
            "leg_type": "PRICE_FLOOR_TO_PRICE_CEILING",
            "anchor_basis": "BODY_TO_BODY",
            "htf_aligned": True,
            "c1": {"index": 10, "timestamp": str(df.iloc[10].open_time), "open": float(df.iloc[10].open), "high": float(df.iloc[10].high), "low": float(df.iloc[10].low), "close": float(df.iloc[10].close), "body_anchor": 99.8},
            "c2": {"index": 17, "timestamp": str(df.iloc[17].open_time), "open": float(df.iloc[17].open), "high": float(df.iloc[17].high), "low": float(df.iloc[17].low), "close": float(df.iloc[17].close), "body_anchor": 104.2},
        })
        with patch.object(strategy_rules_module, "detect_htf_trend", return_value={"trend": "BULLISH", "direction": "BULLISH"}), \
             patch.object(strategy_rules_module, "detect_ltf_leg", return_value=leg), \
             patch.object(strategy_rules_module, "find_junction_candle", return_value=None), \
             patch.object(strategy_rules_module, "detect_custom_order_block", return_value=None), \
             patch.object(structure_validation_module, "detect_secondary_leg", return_value={"valid": True}), \
             patch.object(structure_validation_module, "reconcile_leg", return_value={"status": "CONFIRMED", "confidence": 1.0}), \
             patch.object(structure_validation_module, "validate_leg_anchors", return_value={"valid": True}):
            setup = build_rule_setup(df, "FETUSDT", "4h", "1h", df,
                                     {"leg_require_interaction": True})
        self.assertFalse(setup["valid"])
        self.assertEqual(setup["setup_state"], "UNQUALIFIED_LEG_INTERACTION")
        self.assertEqual(setup["fibonacci"], [])
        self.assertEqual(setup["entries"], [])


if __name__ == "__main__":
    unittest.main()
