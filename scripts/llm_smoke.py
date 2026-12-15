#!/usr/bin/env python3
"""Smoke-test the advisory LLM using only environment configuration.

Usage (from the repo root):

    LLM_ENABLED=true LLM_BASE_URL=... LLM_API_KEY=... LLM_MODEL=... \
        python3 scripts/llm_smoke.py

    # or against a real CSV:
    python3 scripts/llm_smoke.py --raw-csv data/samples/crypto_data.csv --candles 300

The script never prints the API key and never writes files. Exit code is 0
when the LLM returns status=ok, 1 otherwise (so it can gate a deploy check).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SRC = REPO_ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

import pandas as pd  # noqa: E402

from signalo.core.llm.analyst import analyze_llm  # noqa: E402
from signalo.core.llm.config import LlmConfig  # noqa: E402


def _synthetic_frame(rows: int = 120) -> pd.DataFrame:
    prices = [60000 + i * 25 + (i % 7) * 40 for i in range(rows)]
    return pd.DataFrame(
        {
            "open_time": pd.date_range("2024-01-01", periods=rows, freq="h"),
            "open": prices,
            "high": [p + 120 for p in prices],
            "low": [p - 140 for p in prices],
            "close": [p + 30 for p in prices],
            "volume": [100 + i for i in range(rows)],
        }
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Smoke-test the advisory LLM (env only)")
    parser.add_argument("--raw-csv", default=None, help="optional OHLC CSV to use as context")
    parser.add_argument("--candles", type=int, default=120, help="rows to read from the CSV")
    args = parser.parse_args(argv)

    config = LlmConfig.from_env()
    print(
        json.dumps(
            {
                "enabled": config.enabled,
                "configured": config.is_configured(),
                "base_url": config.base_url,
                "model": config.sanitized_model(),
                "timeout_seconds": config.timeout_seconds,
            },
            ensure_ascii=False,
        )
    )

    if args.raw_csv:
        df = pd.read_csv(args.raw_csv).tail(max(50, int(args.candles))).reset_index(drop=True)
    else:
        df = _synthetic_frame()

    price = float(df["close"].iloc[-1])
    block = analyze_llm(
        df,
        market="crypto",
        symbol="BTCUSDT",
        timeframe="4h",
        current_price=price,
        news={
            "asset_score": 0.2,
            "market_score": 0.1,
            "confidence": 40.0,
            "overall": "bullish",
            "total_news": 10,
        },
        model_results={
            "ml_technical": {
                "prediction": price * 1.004,
                "direction_accuracy": 0.57,
                "passed": True,
            }
        },
        accepted_names=["ml_technical"],
        indicator_snapshot={"rsi14": 58.4, "atr14": price * 0.004},
        config=config,
    )
    print(json.dumps(block, ensure_ascii=False, indent=2))
    return 0 if block.get("status") == "ok" else 1


if __name__ == "__main__":
    raise SystemExit(main())
