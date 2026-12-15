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
OUT = OUTPUTS_DIR / "legfix_1h_20261008"
SYMBOLS = ("FETUSDT", "NEARUSDT", "CAKEUSDT", "INJUSDT", "LINKUSDT")
TIMEFRAME = "1h"
ANALYSIS_CANDLES = 500


def get_closed_candles(symbol: str) -> tuple[pd.DataFrame, str]:
    raw = CandleCrawler(timeout=25).get_klines("crypto", symbol, TIMEFRAME, ANALYSIS_CANDLES + 2)
    source = str(raw.attrs.get("data_source", "unknown"))
    candles = closed_candles_only(_normalise_ohlcv(raw), TIMEFRAME)
    candles = candles.tail(ANALYSIS_CANDLES).reset_index(drop=True)
    candles.attrs["data_source"] = source
    if len(candles) < 400:
        raise RuntimeError(f"only {len(candles)} closed candles returned")
    if candles.close.nunique() < 100:
        raise RuntimeError("data quality check failed: insufficient distinct hourly closes")
    if not candles.open_time.is_monotonic_increasing or candles.open_time.duplicated().any():
        raise RuntimeError("data quality check failed: duplicate or non-monotonic candle times")
    return candles, source


def main() -> None:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S") + "Z"
    data_dir = OUT / "data"
    strategy_dir = OUT / "alirezastrategy"
    technical_dir = OUT / "technicalview"
    for folder in (data_dir, strategy_dir, technical_dir):
        folder.mkdir(parents=True, exist_ok=True)

    manifest: dict = {
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "timeframe": TIMEFRAME,
        "analysis_candles_requested": ANALYSIS_CANDLES,
        "bar_policy": "closed_candles_only",
        "symbols": {},
    }

    for symbol in SYMBOLS:
        print(f"[{symbol}] downloading {ANALYSIS_CANDLES} closed {TIMEFRAME} candles", flush=True)
        candles, source = get_closed_candles(symbol)
        data_path = data_dir / f"{symbol}_{TIMEFRAME}_{stamp}.csv"
        candles.to_csv(data_path, index=False)
        data_start = pd.Timestamp(candles.open_time.iloc[0]).isoformat()
        data_end = pd.Timestamp(candles.open_time.iloc[-1]).isoformat()
        symbol_result: dict = {
            "data_source": source,
            "data_csv": str(data_path),
            "analysis_candles_used": len(candles),
            "first_candle_open_utc": data_start,
            "last_candle_open_utc": data_end,
            "distinct_closes": int(candles.close.nunique()),
        }

        print(f"[{symbol}] running AlirezaStrategy", flush=True)
        strategy_request = StrategyRequest(
            symbol=symbol,
            timeframe=TIMEFRAME,
            candle_count=ANALYSIS_CANDLES,
            raw_csv=str(data_path),
            use_ml=False,
            use_news=False,
            forecast_candles=20,
            save_data=False,
            save_chart=True,
            output_dir=str(strategy_dir),
            run_id=f"{symbol}_{TIMEFRAME}_{stamp}",
        )
        strategy_report = StrategyService(root=ROOT).analyze(strategy_request)
        strategy_report["upstream_market_data_source"] = source
        report_path = strategy_dir / f"{symbol}_{TIMEFRAME}_{stamp}_report.json"
        report_path.write_text(json.dumps(strategy_report, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
        symbol_result["alirezastrategy"] = {
            "status": strategy_report.get("status"),
            "setup_state": strategy_report.get("setup_state"),
            "higher_timeframe_trend": strategy_report.get("trend"),
            "leg": strategy_report.get("leg"),
            "leg_interaction_qualification": strategy_report.get("leg_qualification"),
            "leg_reconciliation": strategy_report.get("leg_reconciliation"),
            "chart_path": strategy_report.get("chart_path"),
            "report_path": str(report_path),
        }

        print(f"[{symbol}] running TechnicalView", flush=True)
        def cached_klines(self, market="crypto", requested_symbol=None, interval="1h", total_candles=5000):
            if str(requested_symbol).upper() != symbol:
                raise ValueError(f"requested unexpected symbol: {requested_symbol}")
            result = candles.copy().tail(int(total_candles)).reset_index(drop=True)
            result.attrs["data_source"] = source
            return result

        with patch.object(CandleCrawler, "get_klines", cached_klines):
            view_report = run_technical_view(TechnicalViewRequest(
                symbol=symbol,
                timeframe=TIMEFRAME,
                analysis_candles=ANALYSIS_CANDLES,
                chart_candles=50,
                market_type="crypto",
                output_dir=str(technical_dir),
            ))
        symbol_result["technicalview"] = {
            "analysis_direction": view_report.get("analysis_direction"),
            "higher_timeframe_trend": (view_report.get("htf_context") or {}).get("trend"),
            "leg": view_report.get("leg"),
            "leg_interaction_qualification": view_report.get("leg_interaction_qualification"),
            "leg_drawing_gate": view_report.get("leg_drawing_gate"),
            "chart_path": view_report.get("chart_path"),
            "report_path": view_report.get("report_path"),
        }
        manifest["symbols"][symbol] = symbol_result
        (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
        leg = symbol_result["alirezastrategy"].get("leg") or {}
        view_leg = symbol_result["technicalview"].get("leg") or {}
        print(
            f"[{symbol}] done | {source} | Alireza {strategy_report.get('status')}/{strategy_report.get('setup_state')} "
            f"leg={leg.get('start_index')}->{leg.get('end_index')} | TechnicalView {view_report.get('analysis_direction')} "
            f"leg={view_leg.get('start_index')}->{view_leg.get('end_index')}", flush=True
        )

    manifest_path = OUT / "manifest.json"
    lines = [
        "# خروجی‌های تشخیص LEG — تایم‌فریم ۱ساعته",
        "",
        f"- زمان تولید UTC: {manifest['created_at_utc']}",
        f"- سیاست کندل: فقط کندل‌های بسته‌شده؛ {ANALYSIS_CANDLES} کندل در تحلیل",
        "- خطوط AlirezaStrategy و TechnicalView هر دو از همین CSVهای ذخیره‌شده استفاده کرده‌اند.",
        "- مسیر اجرا: `AlirezaStrategy` با ML/news غیرفعال؛ `TechnicalView` با پیش‌بینی داخلی خود ماژول.",
        "",
        "| نماد | منبع داده | آخرین کندل بستهٔ UTC | AlirezaStrategy | TechnicalView |",
        "|---|---|---|---|---|",
    ]
    for symbol, item in manifest["symbols"].items():
        a = item["alirezastrategy"]
        t = item["technicalview"]
        a_leg = a.get("leg") or {}
        t_leg = t.get("leg") or {}
        a_status = f"{a.get('status')} / {a.get('setup_state')} / {a_leg.get('reason', 'no valid leg')}"
        t_status = f"{t.get('analysis_direction')} / {t_leg.get('reason', 'no valid leg')}"
        lines.append(f"| {symbol} | {item['data_source']} | {item['last_candle_open_utc']} | {a_status} | {t_status} |")
    lines.extend([
        "",
        "تصاویر PNG در پوشه‌های `alirezastrategy/` و `technicalview/` و گزارش‌های JSON کنار آن‌ها هستند. داده‌های ساعتی استفاده‌شده در `data/` قرار دارد.",
        "اگر وضعیت `NO LEG FOUND` یا `NO TRADE` دیده می‌شود، نمودار نتیجهٔ خود ماژول را نشان می‌دهد (مثلاً جهت HTF نامشخص یا نبود لگِ واجدشرایط)؛ نمودار به‌صورت مصنوعی لگ/ورود نمی‌سازد.",
        "",
    ])
    (OUT / "README_FA.md").write_text("\n".join(lines), encoding="utf-8")
    print(f"COMPLETE: {OUT}", flush=True)


if __name__ == "__main__":
    main()
