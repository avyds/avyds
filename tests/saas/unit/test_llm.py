"""Unit tests for the advisory LLM (offline, mocked, no network)."""
from __future__ import annotations

import json

import pandas as pd

from signalo.core.llm.analyst import analyze_llm
from signalo.core.llm.client import LlmOffline
from signalo.core.llm.config import LlmConfig
from signalo.core.llm.context import build_llm_context, context_hash
from signalo.core.llm.prompts import PROMPT_VERSION


def _frame(n=80, price=100.0):
    idx = pd.date_range("2024-01-01", periods=n, freq="h")
    data = {
        "open_time": idx,
        "open": [price] * n,
        "high": [price + 1] * n,
        "low": [price - 1] * n,
        "close": [price + (i % 5) * 0.1 for i in range(n)],
        "volume": [10.0] * n,
    }
    return pd.DataFrame(data)


def _cfg(**over):
    base = dict(enabled=True, base_url="https://llm.example/v1", api_key="k", model="m",
                timeout_seconds=5.0, max_tokens=200)
    base.update(over)
    return LlmConfig(**base)


class _OkClient:
    def __init__(self, payload=None):
        self.payload = payload or {
            "direction": "long",
            "confidence_pct": 70,
            "summary_fa": "شرایط صعودی است.",
            "reasons": ["EMA صعودی"],
            "risks": ["نوسان"],
        }
        self.calls = 0

    def complete(self, messages):
        self.calls += 1
        assert messages[0]["role"] == "system"
        return json.dumps(self.payload, ensure_ascii=False)


def test_disabled_when_not_enabled():
    df = _frame()
    out = analyze_llm(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                      current_price=100.0, config=_cfg(enabled=False), client=_OkClient())
    assert out["status"] == "disabled"
    assert out["direction"] == "unknown"


def test_disabled_when_missing_key():
    df = _frame()
    out = analyze_llm(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                      current_price=100.0, config=_cfg(api_key=""), client=_OkClient())
    assert out["status"] == "disabled"


def test_insufficient_data_short_frame():
    df = _frame(n=10)
    client = _OkClient()
    out = analyze_llm(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                      current_price=100.0, config=_cfg(), client=client)
    assert out["status"] == "insufficient_data"
    assert client.calls == 0


def test_ok_path_grounds_and_validates():
    df = _frame()
    client = _OkClient()
    out = analyze_llm(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                      current_price=100.0, news={"asset_score": 0.2, "market_score": 0.1},
                      model_results={"ml_technical": {"prediction": 101.0, "direction_accuracy": 0.6, "passed": True}},
                      accepted_names=["ml_technical"],
                      indicator_snapshot={"rsi14": 60.0}, config=_cfg(), client=client)
    assert out["status"] == "ok"
    assert out["direction"] == "long"
    assert out["prompt_version"] == PROMPT_VERSION
    assert out["input_hash"]
    assert client.calls == 1


def test_offline_maps_to_status_not_raise():
    df = _frame()

    class _Down:
        def complete(self, messages):
            raise LlmOffline("boom")

    out = analyze_llm(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                      current_price=100.0, config=_cfg(), client=_Down())
    assert out["status"] == "offline"
    assert out["direction"] == "unknown"


def test_invalid_json_maps_to_invalid():
    df = _frame()

    class _Bad:
        def complete(self, messages):
            return "not json at all"

    out = analyze_llm(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                      current_price=100.0, config=_cfg(), client=_Bad())
    assert out["status"] == "invalid"


def test_invented_trade_level_is_rejected():
    df = _frame()
    client = _OkClient(
        {
            "direction": "long",
            "confidence_pct": 80,
            "summary_fa": "قیمت هدف ۱۲۰۰۰۰ دلار است.",
            "reasons": ["هدف ۱۲۰۰۰۰ را می‌بیند"],
            "risks": ["حد ضرر ۹۵۰۰۰"],
        }
    )
    out = analyze_llm(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                      current_price=100.0, config=_cfg(), client=client)
    assert out["status"] == "invalid"
    assert out["direction"] == "unknown"


def test_grounded_summary_with_indicator_numbers_is_accepted():
    df = _frame()
    client = _OkClient(
        {
            "direction": "stayout",
            "confidence_pct": 40,
            "summary_fa": "RSI در ۵۸.۴ و فاصله EMA برابر ۰.۱۲٪ است.",
            "reasons": ["RSI بالای ۵۰"],
            "risks": ["نوسان ATR"],
        }
    )
    out = analyze_llm(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                      current_price=100.0, config=_cfg(), client=client)
    assert out["status"] == "ok"


def test_context_is_deterministic_and_finite():
    df = _frame()
    c1 = build_llm_context(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                           current_price=100.0, news={"asset_score": 0.5},
                           model_results={}, accepted_names=[],
                           indicator_snapshot={"rsi14": 70.0})
    c2 = build_llm_context(df, market="crypto", symbol="BTCUSDT", timeframe="4h",
                           current_price=100.0, news={"asset_score": 0.5},
                           model_results={}, accepted_names=[],
                           indicator_snapshot={"rsi14": 70.0})
    assert context_hash(c1) == context_hash(c2)
    assert len(c1["ohlc_tail"]) <= 20
    json.dumps(c1, allow_nan=False)


def test_config_from_env_and_redaction():
    cfg = LlmConfig.from_env({"LLM_ENABLED": "true", "LLM_API_KEY": "secret", "LLM_MODEL": "x"})
    assert cfg.is_configured()
    assert "secret" not in repr(cfg)
