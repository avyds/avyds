from __future__ import annotations

import argparse
import sys
from pathlib import Path

from signalo.strategies.technicalview.chart import TechnicalViewRequest, run_technical_view


def _prompt(label: str, default: str) -> str:
    try:
        value = input(f"{label} [{default}]: ").strip()
    except EOFError:
        value = ""
    return value or default


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Receive market candles, run NewPredictor, and save a structure/forecast chart."
    )
    parser.add_argument("--symbol", help="Crypto symbol; e.g. INJ or INJUSDT")
    parser.add_argument("--timeframe", help="Candle timeframe; e.g. 5m, 1h")
    parser.add_argument("--analysis-candles", type=int, help="Number of candles fetched/analyzed")
    parser.add_argument("--chart-candles", type=int, help="Candles displayed (15–50)")
    parser.add_argument("--market", default="crypto", help="crypto, forex, or stock")
    parser.add_argument("--output-dir", help="Optional output directory")
    parser.add_argument("--risk-profile", default="medium")
    parser.add_argument("--capital", type=float, default=0.0)
    args = parser.parse_args()

    interactive = not any((args.symbol, args.timeframe, args.analysis_candles is not None, args.chart_candles is not None))
    if interactive:
        print("TechnicalView — Data is fetched from the project's existing CandleCrawler.")
        symbol = _prompt("Asset symbol", "INJUSDT")
        timeframe = _prompt("Timeframe", "5m")
        analysis_candles = int(_prompt("Candles to fetch/analyze", "500"))
        chart_candles = int(_prompt("Candles to show (15–50)", "40"))
        market = _prompt("Market (crypto/forex/stock)", args.market)
        output_dir = _prompt("Output directory", "results/technicalview")
    else:
        symbol = args.symbol or "INJUSDT"
        timeframe = args.timeframe or "5m"
        analysis_candles = args.analysis_candles if args.analysis_candles is not None else 500
        chart_candles = args.chart_candles if args.chart_candles is not None else 40
        market = args.market
        output_dir = args.output_dir

    request = TechnicalViewRequest(
        symbol=symbol,
        timeframe=timeframe,
        analysis_candles=analysis_candles,
        chart_candles=chart_candles,
        market_type=market,
        output_dir=output_dir,
        risk_profile=args.risk_profile,
        capital=args.capital,
    )
    try:
        result = run_technical_view(request)
    except Exception as exc:
        print(f"TechnicalView failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1

    print("\n" + result["newpredictor_text"])
    print(f"Technical structure direction: {result['analysis_direction']} (score {result['analysis_direction_score']:+.3f})")
    if result.get("analysis_direction_reasons"):
        print("Structure reasons: " + "; ".join(result["analysis_direction_reasons"]))
    print(f"Chart saved: {result['chart_path']}")
    print(f"Analysis report saved: {result['report_path']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
