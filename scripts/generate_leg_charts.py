#!/usr/bin/env python3
"""Generate the LEG/Fibonacci deliverables with live Binance API candles.

* AlirezaStrategy -> exactly the newest 70 candles, the newest LEG between a
  confirmed price floor and a confirmed price ceiling, its Fibonacci retracement
  (0% at the LEG origin, 100% at the LEG endpoint) and the golden 61.8%-78.6%
  zone shaded in light blue at 50% opacity.
* TechnicalView  -> every LEG drawn inside the viewport, no Fibonacci at all.

Candles come from the project's own data pipeline (Binance Spot REST klines,
``GET /api/v3/klines``, with Wallex/Nobitex fallbacks), i.e. from the same
open/close values the detectors read.

Usage:  python3 generate_leg_charts.py [SYMBOL ...]
"""
from __future__ import annotations

import json
import sys
from signalo.paths import OUTPUTS_DIR, REPO_ROOT

ROOT = REPO_ROOT
from signalo.strategies.alirezastrategy.core import StrategyRequest, StrategyService  # noqa: E402
from signalo.strategies.technicalview.chart import TechnicalViewRequest, run_technical_view  # noqa: E402

DEFAULT_SYMBOLS = ("FILUSDT", "CAKEUSDT")
OUT = OUTPUTS_DIR / "leg_redefinition"
OUT.mkdir(parents=True, exist_ok=True)


def run_alireza(symbol: str, timeframe: str = "4h", htf: str = "12h", candles: int = 500) -> dict:
    target = OUT / "alirezastrategy"
    request = StrategyRequest(symbol=symbol, timeframe=timeframe, higher_timeframe=htf,
                              candle_count=candles, chart_candles=70, save_data=True,
                              save_chart=True, output_dir=str(target), use_ml=False, use_news=False)
    report = StrategyService().analyze(request)
    leg = report.get("leg") or {}
    summary = {
        "symbol": symbol, "timeframe": timeframe, "higher_timeframe": htf,
        "trend": report.get("trend"), "direction": report.get("direction"),
        "status": report.get("status"), "setup_state": report.get("setup_state"),
        "chart_candles_rendered": report.get("chart_candles_rendered"),
        "chart_path": report.get("chart_path"),
        "leg": {k: leg.get(k) for k in
                ("valid", "start_index", "end_index", "start_label", "end_label",
                 "leg_open", "leg_close", "leg_low", "leg_high", "leg_duration_bars",
                 "moved_between_price_floor_and_ceiling", "directionality_ratio",
                 "price_ceiling_count", "price_floor_count",
                 "rejected_not_between_floor_and_ceiling")},
        "leg_search": report.get("leg_search"),
        "fibonacci_for_chart": report.get("fibonacci_for_chart"),
        "golden_fib_zone": report.get("golden_fib_zone"),
        "advisory_warnings": report.get("advisory_warnings"),
        "saved_files": report.get("saved_files"),
    }
    (OUT / f"{symbol}_{timeframe}_alirezastrategy_summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False, default=str), encoding="utf-8")
    return summary


def run_technicalview(symbol: str, timeframe: str = "4h", candles: int = 500, chart_candles: int = 50) -> dict:
    target = OUT / "technicalview"
    target.mkdir(parents=True, exist_ok=True)
    request = TechnicalViewRequest(symbol=symbol, timeframe=timeframe, analysis_candles=candles,
                                   chart_candles=chart_candles, output_dir=str(target))
    result = run_technical_view(request)
    summary = {
        "symbol": symbol, "timeframe": timeframe, "chart_candles": chart_candles,
        "leg_count": result.get("leg_count"),
        "legs": [{"start_index": item.get("start_index"), "end_index": item.get("end_index"),
                  "leg_open": item.get("leg_open"), "leg_close": item.get("leg_close"),
                  "start_label": item.get("start_label"), "end_label": item.get("end_label")}
                 for item in (result.get("legs") or [])],
        "fibonacci": result.get("fibonacci"),
        "fibonacci_drawn": result.get("fibonacci_drawn"),
        "leg_drawing_gate": result.get("leg_drawing_gate"),
        "chart_path": result.get("chart_path"),
    }
    (OUT / f"{symbol}_{timeframe}_technicalview_summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False, default=str), encoding="utf-8")
    return summary


def main() -> int:
    symbols = tuple(sys.argv[1:]) or DEFAULT_SYMBOLS
    for symbol in symbols:
        print("=" * 78)
        print("AlirezaStrategy", symbol)
        try:
            a = run_alireza(symbol)
            print(f"  trend={a['trend']} direction={a['direction']} status={a['status']} "
                  f"rendered_candles={a['chart_candles_rendered']}")
            print(f"  leg={a['leg']}")
            print(f"  chart={a['chart_path']}")
        except Exception as exc:  # noqa: BLE001
            print("  FAILED:", type(exc).__name__, exc)
        print("TechnicalView", symbol)
        try:
            t = run_technicalview(symbol)
            print(f"  legs_drawn={t['leg_count']} fibonacci_drawn={t['fibonacci_drawn']} "
                  f"status={t['fibonacci']['status']}")
            print(f"  chart={t['chart_path']}")
        except Exception as exc:  # noqa: BLE001
            print("  FAILED:", type(exc).__name__, exc)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())