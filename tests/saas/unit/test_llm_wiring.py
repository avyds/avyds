"""LLM wiring: ensemble unchanged, opt-in block present only when requested."""
from __future__ import annotations

import pandas as pd

from signalo.core.llm.config import LlmConfig
from signalo.forecast_core import ForecastParams, compute_forecast


def _frame(n=200, price=50000.0):
    idx = pd.date_range("2024-01-01", periods=n, freq="h")
    return pd.DataFrame({
        "open_time": idx,
        "open": [price] * n,
        "high": [price + 50] * n,
        "low": [price - 50] * n,
        "close": [price + (i % 7) for i in range(n)],
        "volume": [100.0] * n,
    })


class _OkClient:
    def complete(self, messages):
        import json
        return json.dumps({
            "direction": "stayout",
            "confidence_pct": 40,
            "summary_fa": "سیگنال مشخصی نیست.",
            "reasons": ["اخبار خنثی"],
            "risks": ["نوسان"],
        }, ensure_ascii=False)


def test_no_llm_by_default():
    df = _frame()
    params = ForecastParams(market="crypto", symbol="BTCUSDT", timeframe="4h",
                            news_mode="off", candles=200)
    out = compute_forecast(df, params, data_source="test", run_id="r1")
    assert out["llm"] is None
    assert "llm" not in out["analysis"]


def test_llm_opt_in_does_not_change_numeric_results():
    df = _frame()
    base = ForecastParams(market="crypto", symbol="BTCUSDT", timeframe="4h",
                          news_mode="off", candles=200)
    ref = compute_forecast(df, base, data_source="test", run_id="r1")
    llm_params = ForecastParams(market="crypto", symbol="BTCUSDT", timeframe="4h",
                                news_mode="off", candles=200, include_llm=True)
    cfg = LlmConfig(enabled=True, base_url="https://x/v1", api_key="k",
                    model="m", timeout_seconds=5.0, max_tokens=200)
    out = compute_forecast(df, llm_params, data_source="test", run_id="r1",
                           llm_config=cfg, llm_client=_OkClient())
    assert out["llm"] is not None
    assert out["llm"]["status"] == "ok"
    assert out["target_price"] == ref["target_price"]
    assert out["current_price"] == ref["current_price"]
    assert out["risk"] == ref["risk"]
    assert out["analysis"] == ref["analysis"]


def test_llm_disabled_without_env_still_returns_block():
    df = _frame()
    params = ForecastParams(market="crypto", symbol="BTCUSDT", timeframe="4h",
                            news_mode="off", candles=200, include_llm=True)
    cfg = LlmConfig(enabled=False, base_url="https://x/v1", api_key="",
                    model="m", timeout_seconds=5.0, max_tokens=200)
    out = compute_forecast(df, params, data_source="test", run_id="r1", llm_config=cfg)
    assert out["llm"]["status"] == "disabled"
