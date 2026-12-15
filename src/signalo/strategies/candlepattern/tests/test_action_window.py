import unittest
from signalo.strategies.candlepattern.pattern_validator import select_patterns

class ActionWindowTests(unittest.TestCase):
    def test_pattern_is_actionable_for_zero_to_two_later_closed_candles(self):
        for age in (0, 1, 2):
            row = {"pattern_id": "bull_flag", "pattern_category": "continuation",
                   "status": "confirmed", "start_index": 0, "end_index": 100 - age,
                   "direction": "bullish", "confidence_score": 0.9, "evidence": {}}
            selected = select_patterns([row], last_index=100, action_window=5)
            self.assertEqual(selected[0]["status"], "confirmed")

    def test_pattern_expires_after_window(self):
        for age in (6, 10, 20):
            row = {"pattern_id": "bull_flag", "pattern_category": "continuation",
                   "status": "confirmed", "start_index": 0, "end_index": 100 - age,
                   "direction": "bullish", "confidence_score": 0.9, "evidence": {}}
            selected = select_patterns([row], last_index=100, action_window=5)
            self.assertTrue(all(p["status"] == "expired" for p in selected))

if __name__ == "__main__":
    unittest.main()
