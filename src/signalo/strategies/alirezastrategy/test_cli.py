from __future__ import annotations

import io
import unittest
from contextlib import redirect_stdout

try:
    from .test import show
except ImportError:
    from test import show


class StrategyCliDisplayTests(unittest.TestCase):
    def test_show_accepts_current_report_without_legacy_market_levels(self):
        report = {
            "symbol": "INJUSDT",
            "timeframe": "1h",
            "higher_timeframe": "4h",
            "trend": "BULLISH",
            "direction": "LONG",
            "fibonacci": {"status": "VALIDATED", "anchor": {"a": 95.0, "b": 105.0},
                          "levels": [{"level": 50.0, "price": 100.0}]},
            "entries": [{"price": 99.0, "level": "FIB_61_8"}],
            "stop_loss": None,
            "targets": [],
            "ml_prediction": {"status": "AVAILABLE"},
            "ml_confidence": 0.6,
            "risk_score": None,
            "risk_level": "NOT_COMPUTED_UNTIL_FILL",
            "capital_allocation": 0.0,
            "leverage": 1.0,
            "verification_status": "CONFIRMATION_ONLY_ML_NON_BLOCKING",
            "verification": {},
            "sanity": {"passed": True, "errors": []},
            "news_status": "OPTIONAL_CONTEXT_NOT_REQUIRED",
            "status": "READY",
            "candles_used": 500,
            "latency_ms": 12.3,
            "warnings": [],
            "saved_files": {},
        }
        output = io.StringIO()
        with redirect_stdout(output):
            show(report)
        text = output.getvalue()
        self.assertIn("Rolling levels", text)
        self.assertIn("Not included in this report", text)
        self.assertIn("READY", text)
        self.assertIn("Fib 50.0", text)

    def test_show_accepts_legacy_market_levels_mapping(self):
        report = {
            "market_levels": {
                "25": {"window_high": 110.0, "window_low": 90.0, "position_in_range": 0.5}
            },
            "fibonacci": {},
            "ml_prediction": {},
            "verification": {},
            "sanity": {"passed": False, "errors": ["invalid"]},
            "entries": [],
            "targets": [],
            "warnings": [],
        }
        output = io.StringIO()
        with redirect_stdout(output):
            show(report)
        text = output.getvalue()
        self.assertIn("25C High", text)
        self.assertIn("110.0", text)
        self.assertIn("25C Position", text)


if __name__ == "__main__":
    unittest.main()
