"""Regression matrix for the restored 15 personal-runner strategy presets."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from signalo.core.data_pipeline import CandleCrawler
from signalo.strategies.personal_full_run.legacy_run import MODEL_TIMEFRAMES, run_one


def make_frame(n: int = 260) -> pd.DataFrame:
    index = pd.date_range("2024-01-01", periods=n, freq="h", tz="UTC")
    close = 100 * (1 + 0.0015 * np.arange(n) + 0.02 * np.sin(np.arange(n) / 8))
    frame = pd.DataFrame(
        {
            "open_time": index,
            "open": close * 0.999,
            "high": close * 1.01,
            "low": close * 0.99,
            "close": close,
            "volume": np.linspace(10, 30, n),
        }
    )
    frame.attrs["data_source"] = "fixture"
    frame.attrs["symbol"] = "BTCUSDT"
    return frame


@pytest.fixture()
def fixture_market(monkeypatch: pytest.MonkeyPatch) -> None:
    frame = make_frame()

    def fake_klines(self, market="crypto", symbol=None, interval="4h",
                    total_candles=500, **kwargs):  # noqa: ANN001, ANN002, ANN003
        return frame.tail(int(total_candles)).copy()

    def fake_crypto(self, symbol, interval, total_candles, **kwargs):  # noqa: ANN001, ANN002, ANN003
        return frame.tail(int(total_candles)).copy()

    monkeypatch.setattr(CandleCrawler, "get_klines", fake_klines)
    monkeypatch.setattr(CandleCrawler, "get_crypto_klines", fake_crypto)


@pytest.mark.parametrize("model", list(MODEL_TIMEFRAMES))
def test_all_personal_runner_models_execute(model: str, fixture_market: None,
                                            tmp_path: Path) -> None:
    timeframe = MODEL_TIMEFRAMES[model][0]
    row = run_one(
        model,
        "BTCUSDT",
        timeframe,
        tmp_path / model,
        candles=200,
        chart=40,
        save_chart=False,
    )

    assert row["ok"] is True, row.get("error")
    assert row["status"] not in {"ERROR", ""}


@pytest.mark.parametrize(
    "model,timeframe",
    [
        ("technicalview_no_ai", "4h"),
        ("candlepattern_no_ml", "1h"),
        ("scalp_vwap_pullback", "5m"),
        ("alirezastrategy", "4h"),
    ],
)
def test_each_strategy_family_draws_a_png(model: str, timeframe: str,
                                          fixture_market: None, tmp_path: Path) -> None:
    row = run_one(
        model,
        "BTCUSDT",
        timeframe,
        tmp_path / model,
        candles=200,
        chart=40,
        save_chart=True,
    )

    assert row["ok"] is True, row.get("error")
    assert row["chart_path"]
    chart = Path(row["chart_path"])
    assert chart.is_file()
    assert chart.read_bytes().startswith(b"\x89PNG\r\n\x1a\n")
