from __future__ import annotations

import json
from datetime import datetime, timezone
from unittest.mock import patch

import pandas as pd

from signalo.core.data_pipeline import CandleCrawler, _normalise_ohlcv
from signalo.strategies.alirezastrategy.core import StrategyRequest, StrategyService
from signalo.strategies.alirezastrategy.strategy_rules import closed_candles_only
from signalo.strategies.technicalview.chart import TechnicalViewRequest, run_technical_view

from signalo.paths import OUTPUTS_DIR, REPO_ROOT

ROOT = REPO_ROOT
SYMBOL = "FILUSDT"
TIMEFRAME = "4h"
ANALYSIS_CANDLES = 500
DISPLAY_CANDLES = 50


def get_closed_candles() -> tuple[pd.DataFrame, str]:
    raw = CandleCrawler(timeout=25).get_klines(
        "crypto", SYMBOL, TIMEFRAME, ANALYSIS_CANDLES + 2
    )
    source = str(raw.attrs.get("data_source", "unknown"))
    if source.lower() != "binance":
        raise RuntimeError(f"Expected Binance candles for same-source reproduction; got {source}")
    candles = closed_candles_only(_normalise_ohlcv(raw), TIMEFRAME)
    candles = candles.tail(ANALYSIS_CANDLES).reset_index(drop=True)
    candles.attrs["data_source"] = source
    if len(candles) != ANALYSIS_CANDLES:
        raise RuntimeError(f"Expected {ANALYSIS_CANDLES} closed candles, got {len(candles)}")
    if candles.close.nunique() < 100:
        raise RuntimeError("Data quality check failed: insufficient distinct closes")
    if not candles.open_time.is_monotonic_increasing or candles.open_time.duplicated().any():
        raise RuntimeError("Data quality check failed: duplicate or non-monotonic candle times")
    return candles, source


def main() -> None:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = OUTPUTS_DIR / f"FIL_fibonacci_direction_fix_4h_500_50_{stamp}"
    data_dir = out / "data"
    strategy_dir = out / "alirezastrategy"
    technical_dir = out / "technicalview"
    for folder in (data_dir, strategy_dir, technical_dir):
        folder.mkdir(parents=True, exist_ok=True)

    candles, source = get_closed_candles()
    csv_path = data_dir / f"{SYMBOL}_{TIMEFRAME}_{stamp}.csv"
    candles.to_csv(csv_path, index=False)

    strategy_request = StrategyRequest(
        symbol=SYMBOL,
        timeframe=TIMEFRAME,
        candle_count=ANALYSIS_CANDLES,
        raw_csv=str(csv_path),
        use_ml=False,
        use_news=False,
        forecast_candles=20,
        chart_candles=DISPLAY_CANDLES,
        save_data=False,
        save_chart=True,
        output_dir=str(strategy_dir),
        run_id=f"{SYMBOL}_{TIMEFRAME}_{stamp}",
    )
    strategy_report = StrategyService(root=ROOT).analyze(strategy_request)
    strategy_report["upstream_market_data_source"] = source
    strategy_report_path = strategy_dir / f"{SYMBOL}_{TIMEFRAME}_{stamp}_report.json"
    strategy_report_path.write_text(
        json.dumps(strategy_report, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
    )

    def cached_klines(self, market="crypto", symbol=None, interval=TIMEFRAME, total_candles=5000):
        if str(symbol).upper() != SYMBOL or str(interval) != TIMEFRAME:
            raise ValueError(f"Unexpected TechnicalView request: {symbol} {interval}")
        result = candles.copy().tail(int(total_candles)).reset_index(drop=True)
        result.attrs["data_source"] = source
        return result

    with patch.object(CandleCrawler, "get_klines", cached_klines):
        technical_report = run_technical_view(TechnicalViewRequest(
            symbol=SYMBOL,
            timeframe=TIMEFRAME,
            analysis_candles=ANALYSIS_CANDLES,
            chart_candles=DISPLAY_CANDLES,
            market_type="crypto",
            output_dir=str(technical_dir),
        ))

    def fib_summary(report: dict, key: str, fallback_key: str | None = None) -> dict:
        fib = report.get(key) or {}
        if not fib.get("levels") and fallback_key:
            fib = report.get(fallback_key) or fib
        anchor = fib.get("anchor") or {}
        return {
            "status": fib.get("status"),
            "orientation": fib.get("level_orientation"),
            "direction": fib.get("direction", anchor.get("direction")),
            "start_index": anchor.get("start_index"),
            "end_index": anchor.get("end_index"),
            "start_price": anchor.get("start_price"),
            "end_price": anchor.get("end_price"),
            "levels": fib.get("levels", []),
            "trade_eligible": fib.get("trade_eligible"),
        }

    summary = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "symbol": SYMBOL,
        "timeframe": TIMEFRAME,
        "data_source": source,
        "analysis_candles": len(candles),
        "display_candles": DISPLAY_CANDLES,
        "first_candle_open_utc": pd.Timestamp(candles.open_time.iloc[0]).isoformat(),
        "last_candle_open_utc": pd.Timestamp(candles.open_time.iloc[-1]).isoformat(),
        "shared_csv": str(csv_path),
        "alirezastrategy": {
            "status": strategy_report.get("status"),
            "setup_state": strategy_report.get("setup_state"),
            "trade_direction": strategy_report.get("direction"),
            "leg": strategy_report.get("leg"),
            "confirmed_fibonacci": fib_summary(strategy_report, "fibonacci_for_chart"),
            "chart_fibonacci": fib_summary(strategy_report, "fibonacci_for_chart", "fibonacci_preview"),
            "order_block": strategy_report.get("order_block"),
            "chart_path": strategy_report.get("chart_path"),
            "report_path": str(strategy_report_path),
        },
        "technicalview": {
            "analysis_direction": technical_report.get("analysis_direction"),
            "leg": technical_report.get("leg"),
            "leg_drawing_gate": technical_report.get("leg_drawing_gate"),
            "confirmed_fibonacci": fib_summary(technical_report, "fibonacci"),
            "chart_fibonacci": fib_summary(technical_report, "fibonacci", "fibonacci_preview"),
            "order_block": technical_report.get("order_block"),
            "chart_path": technical_report.get("chart_path"),
            "report_path": technical_report.get("report_path"),
        },
        "chart_orientation_contract": "0_PERCENT_AT_LEG_START_100_PERCENT_AT_LEG_END",
        "trading_entry_formula_changed": False,
    }
    summary_path = out / "run_summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    readme = [
        "# FILUSDT — اصلاح جهت Fibonacci",
        "",
        f"- زمان تولید (UTC): {summary['generated_at_utc']}",
        f"- نماد/تایم‌فریم: {SYMBOL} / {TIMEFRAME}",
        f"- منبع کندل‌های مشترک: {source}",
        f"- کندل‌های تحلیل / نمایش: {len(candles)} / {DISPLAY_CANDLES}",
        f"- بازهٔ کندل: {summary['first_candle_open_utc']} تا {summary['last_candle_open_utc']}",
        "- قرارداد چارت: ۰٪ در مبدأ LEG، ۱۰۰٪ در انتهای LEG؛ جهت Bullish از کف به سقف و Bearish از سقف به کف.",
        "- فرمول سطوح ورود و ریسک تغییر نکرده است. تصاویر نمودار، تحلیل و توصیهٔ معاملاتی نیستند.",
        "",
        "## خروجی‌ها",
        "",
        f"- AlirezaStrategy: `{strategy_report.get('chart_path')}`",
        f"- TechnicalView: `{technical_report.get('chart_path')}`",
        f"- گزارش JSON: `{summary_path}`",
        f"- CSV مشترک کندل‌ها: `{csv_path}`",
        "",
    ]
    (out / "README_FA.md").write_text("\n".join(readme), encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2, default=str))
    print(f"OUTPUT_DIR={out}")


if __name__ == "__main__":
    main()
