"""Tests for the pure forecast computation path."""

from __future__ import annotations

import math
from pathlib import Path

import pandas as pd
import pytest

from signalo.forecast_core import (
    ForecastParams,
    compute_forecast,
    load_candles,
)
from signalo.paths import SAMPLE_CRYPTO_CSV

EXPECTED_KEYS = {
    "run_id",
    "market",
    "symbol",
    "timeframe",
    "session",
    "data_source",
    "candles",
    "analysis",
    "methods",
    "current_price",
    "target_price",
    "news",
    "models",
    "accepted_models",
    "rejected_models",
    "test_accuracy",
    "risk",
    "leverage_analysis",
    "quality_gate",
    # Always present; None unless LLM was explicitly requested
    # (forecast-result schema allows llm: null; see test_llm_wiring).
    "llm",
}


def _fixture_df(candles: int = 300) -> pd.DataFrame:
    return pd.read_csv(SAMPLE_CRYPTO_CSV).tail(candles).reset_index(drop=True)


def _assert_finite_tree(value) -> None:
    if isinstance(value, float):
        assert math.isfinite(value), value
    elif isinstance(value, dict):
        for item in value.values():
            _assert_finite_tree(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            _assert_finite_tree(item)


class _FakeCrawler:
    def __init__(self, df: pd.DataFrame) -> None:
        self.df = df
        self.calls: list[tuple] = []

    def get_klines(self, market, symbol, interval, total_candles):
        self.calls.append((market, symbol, interval, total_candles))
        result = self.df.copy()
        result.attrs["data_source"] = "fake"
        return result


def test_load_candles_fixture_is_limited_and_session_filtered() -> None:
    params = ForecastParams(candles=300, session="utc")
    df, source = load_candles(params, fixture_csv=SAMPLE_CRYPTO_CSV)

    assert len(df) == 300
    assert source == "fixture"
    assert "local_hour" in df.columns


def test_load_candles_raw_csv_does_not_truncate() -> None:
    params = ForecastParams(candles=300, session="utc")
    df, source = load_candles(params, raw_csv=SAMPLE_CRYPTO_CSV)

    assert len(df) == 5000
    assert source == "local_csv"


def test_load_candles_uses_injected_crawler_without_network() -> None:
    params = ForecastParams(
        market="crypto",
        symbol="BTCUSDT",
        timeframe="4h",
        candles=120,
    )
    fake = _FakeCrawler(_fixture_df(120))

    df, source = load_candles(params, crawler=fake)

    assert len(df) == 120
    assert source == "fake"
    assert fake.calls == [("crypto", "BTCUSDT", "4h", 120)]


def test_load_candles_rejects_raw_and_fixture_together() -> None:
    params = ForecastParams(candles=100)

    with pytest.raises(ValueError, match="mutually exclusive"):
        load_candles(
            params,
            raw_csv=SAMPLE_CRYPTO_CSV,
            fixture_csv=SAMPLE_CRYPTO_CSV,
        )


def test_load_candles_keeps_attrs_concat_safe() -> None:
    params = ForecastParams(
        market="crypto",
        symbol="BTCUSDT",
        timeframe="4h",
        candles=120,
    )
    fake = _FakeCrawler(_fixture_df(120))

    df, _ = load_candles(params, crawler=fake)

    assert "raw_unfiltered" not in df.attrs
    high = df["high"].astype(float)
    low = df["low"].astype(float)
    close = df["close"].astype(float)
    true_range = pd.concat(
        [(high - low).abs(), (high - close.shift()).abs(), (low - close.shift()).abs()],
        axis=1,
    ).max(axis=1)
    assert len(true_range) == len(df)


def test_leverage_features_tolerates_dataframe_attrs_payload() -> None:
    from signalo.core.leverage import _features

    df = _fixture_df(100)
    df.attrs["raw_unfiltered"] = df.copy()

    result = _features(df)

    assert "volatility_20" in result.columns
    assert len(result) == len(df)


def test_indicators_tolerates_dataframe_attrs_payload() -> None:
    from signalo.core.indi import indicators

    df = _fixture_df(100)
    df.attrs["raw_unfiltered"] = df.copy()

    result = indicators(df)

    assert "ema12" in result.columns
    assert len(result) == len(df)


def test_compute_forecast_has_legacy_keys_and_is_deterministic() -> None:
    params = ForecastParams(
        candles=300,
        analysis=("technical",),
        method=("ml",),
        news_mode="off",
    )
    df, source = load_candles(params, fixture_csv=SAMPLE_CRYPTO_CSV)

    first = compute_forecast(
        df,
        params,
        data_source=source,
        run_id="fixed-run",
    )
    second = compute_forecast(
        df,
        params,
        data_source=source,
        run_id="fixed-run",
    )

    assert set(first) == EXPECTED_KEYS
    assert "datasets" not in first
    assert "summary_txt" not in first
    assert "summary_json" not in first
    assert first == second
    _assert_finite_tree(first["current_price"])
    _assert_finite_tree(first["target_price"])
    _assert_finite_tree(first["risk"])
    _assert_finite_tree(first["models"])
    assert first["news"]["total_news"] == 0
    assert first["news"]["status"] == "NEWS_OFFLINE"
    assert first["candles"] == 300


def test_compute_forecast_rejects_insufficient_data() -> None:
    params = ForecastParams(
        candles=300,
        analysis=("technical",),
        method=("ml",),
        news_mode="off",
    )

    with pytest.raises(ValueError, match="INSUFFICIENT_DATA"):
        compute_forecast(
            _fixture_df(49),
            params,
            data_source="fixture",
            run_id="short",
        )


def test_compute_forecast_records_model_exception_without_crashing(
    monkeypatch,
) -> None:
    params = ForecastParams(
        candles=300,
        analysis=("technical",),
        method=("ml",),
        news_mode="off",
    )
    df, source = load_candles(params, fixture_csv=SAMPLE_CRYPTO_CSV)

    def boom(self, method):
        raise RuntimeError("model exploded")

    monkeypatch.setattr(
        "signalo.forecast_core.ForecastEngine.technical",
        boom,
    )

    result = compute_forecast(
        df,
        params,
        data_source=source,
        run_id="model-error",
    )

    assert result["models"]["ml_technical"]["error"] == "model exploded"
    assert result["models"]["ml_technical"]["passed"] is False


def test_compute_forecast_rejects_invalid_news_mode() -> None:
    params = ForecastParams(
        candles=100,
        analysis=("technical",),
        method=("ml",),
        news_mode="invalid",
    )
    df = _fixture_df(100)

    with pytest.raises(ValueError, match="INVALID_NEWS_MODE"):
        compute_forecast(
            df,
            params,
            data_source="fixture",
            run_id="bad-news",
        )


def test_pure_path_creates_no_files(tmp_path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    params = ForecastParams(
        candles=300,
        analysis=("technical",),
        method=("ml",),
        news_mode="off",
    )

    df, source = load_candles(params, fixture_csv=SAMPLE_CRYPTO_CSV)
    compute_forecast(
        df,
        params,
        data_source=source,
        run_id="no-files",
    )

    assert list(Path(tmp_path).iterdir()) == []
