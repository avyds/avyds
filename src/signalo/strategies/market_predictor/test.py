from __future__ import annotations

import argparse
from pathlib import Path

try:
    from .engine import PredictionEngine, PredictionRequest
except ImportError:
    from engine import PredictionEngine, PredictionRequest


def _line(label: str, value) -> None:
    print(f"{label:<22}: {value}")


def show(report: dict) -> None:
    print("=" * 68)
    print("                 NEW PREDICTOR TEST")
    print("=" * 68)
    _line("Symbol", report["symbol"])
    _line("Timeframe", report["timeframe"])
    _line("Candles requested", report["candles_requested"])
    _line("Candles used", report["candles_used"])
    _line("Data source", report["data_source"])
    _line("Data quality", f"{report['data_quality']['score']:.0%}")
    print()
    for name, title in (("technical", "Technical Analysis"), ("fundamental", "Fundamental / News"), ("candle_pattern", "Candle Pattern"), ("key_indicators", "Key Indicators")):
        item = report["analysis"][name]
        print(title)
        _line("  Direction", item.get("direction", "UNKNOWN"))
        if "confidence" in item:
            _line("  Confidence", f"{float(item.get('confidence', 0)):.0%}")
        if name == "fundamental":
            _line("  Available", item.get("available", False))
        print()
    print("-" * 68)
    print("PREDICTIONS")
    for key, item in report["prediction"].items():
        print(key.replace("_", " ").title())
        _line("  Open", f"{item['open']:.6f}")
        _line("  Close", f"{item['close']:.6f}")
        _line("  Direction", item["direction"])
        _line("  Confidence", f"{item['confidence']:.0%}")
        _line("  Model", item["selected_model"])
    print()
    print("-" * 68)
    print("FINAL PREDICTION")
    _line("Direction", report["direction"])
    _line("Confidence", f"{report['confidence']:.0%}")
    _line("Risk", report["risk"]["level"])
    _line("Leverage", f"{report['risk']['leverage']}x")
    _line("Allocation", f"{report['risk']['allocation_pct']:.1%}")
    _line("Stop loss", report["risk"].get("stop_loss", "N/A"))
    _line("Final target", report["risk"].get("final_target", "N/A"))
    for i, target in enumerate(report["risk"].get("take_profits", []), 1):
        _line(f"TP{i}", target)
    print()
    if report["warnings"]:
        print("Warnings:")
        for warning in report["warnings"]:
            print(f"  - {warning}")
    print(f"Latency: {report['latency_ms']} ms")
    print("=" * 68)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run NewPredictor from the terminal")
    parser.add_argument("--symbol", default=None)
    parser.add_argument("--timeframe", default=None)
    parser.add_argument("--candle-count", type=int, default=None)
    parser.add_argument("--market-type", default="crypto")
    parser.add_argument("--raw-csv", default=None)
    parser.add_argument("--risk-profile", default="medium")
    parser.add_argument("--capital", type=float, default=0.0)
    args = parser.parse_args()
    symbol = args.symbol or input("Crypto symbol [BTCUSDT]: ").strip() or "BTCUSDT"
    timeframe = args.timeframe or input("Timeframe [1h]: ").strip() or "1h"
    count = args.candle_count or int(input("Candle count [1000]: ").strip() or "1000")
    report = PredictionEngine().predict(PredictionRequest(symbol=symbol, timeframe=timeframe, candle_count=count, market_type=args.market_type, raw_csv=args.raw_csv, risk_profile=args.risk_profile, capital=args.capital))
    show(report)


if __name__ == "__main__":
    main()
