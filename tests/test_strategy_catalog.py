from __future__ import annotations

from pathlib import Path
import sys

import numpy as np
import pandas as pd
import pytest

from signalo.core.strategy_catalog import (
    catalog_for_client,
    enabled_strategies,
    get_strategy,
    load_strategy_catalog,
)
from signalo.saas.contracts import ForecastRequest, Timeframe, to_payload
from signalo.strategy_core import run_strategy
from signalo.strategy_result_builder import build_strategy_result


def make_frame(n: int = 220, timeframe: str = "1h") -> pd.DataFrame:
    index = pd.date_range("2024-01-01", periods=n, freq="h", tz="UTC")
    close = 100 * (1 + 0.0015 * np.arange(n) + 0.012 * np.sin(np.arange(n) / 7))
    frame = pd.DataFrame(
        {
            "open_time": index,
            "open": close * 0.999,
            "high": close * 1.008,
            "low": close * 0.992,
            "close": close,
            "volume": np.linspace(10, 30, n),
        }
    )
    frame.attrs["data_source"] = "fixture"
    frame.attrs["symbol"] = "BTCUSDT"
    frame.attrs["timeframe"] = timeframe
    return frame


def request_for(strategy_id: str, timeframe: str) -> ForecastRequest:
    return ForecastRequest(
        market="crypto",
        symbol="BTCUSDT",
        timeframe=Timeframe(timeframe),
        analysis=["technical"],
        method=["ml"],
        candles=200,
        strategy=strategy_id,
    )


def test_catalog_is_complete_and_client_shape_is_stable():
    catalog = load_strategy_catalog()
    assert len(catalog) == 15
    assert len(enabled_strategies()) == 15
    client = catalog_for_client()
    assert all({"id", "name", "family", "timeframes", "defaultTimeframe"} <= set(item) for item in client)
    assert get_strategy("technicalview_no_ai")["use_ml"] is False


@pytest.mark.parametrize(
    "strategy_id,timeframe",
    [
        ("technicalview_ai", "4h"),
        ("technicalview_no_ai", "4h"),
        ("technicalviewsimple_ai", "4h"),
        ("technicalviewsimple_no_ai", "4h"),
        ("candlepattern", "1h"),
        ("candlepattern_no_ml", "1h"),
        ("scalp_vwap_pullback", "5m"),
        ("scalp_breakout_retest", "5m"),
        ("scalp_support_resistance_rejection", "5m"),
        ("scalprelaxed_vwap_pullback", "5m"),
        ("scalprelaxed_breakout_retest", "5m"),
        ("scalprelaxed_support_resistance_rejection", "5m"),
        ("alirezastrategy", "4h"),
        ("alirezastrategy_shadow", "4h"),
        ("alirezastrategy_relaxed", "4h"),
    ],
)
def test_every_catalog_strategy_runs_without_files(
    strategy_id: str, timeframe: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    def forbid_write(self, *args, **kwargs):  # noqa: ANN001, ANN002, ANN003
        raise AssertionError(f"unexpected write: {self}")

    monkeypatch.setattr(Path, "write_text", forbid_write)
    monkeypatch.setattr(Path, "write_bytes", forbid_write)
    monkeypatch.setattr(Path, "mkdir", forbid_write)

    frame = make_frame()
    run = run_strategy(
        strategy_id,
        frame,
        timeframe=timeframe,
        symbol="BTCUSDT",
        data_source="fixture",
    )
    request = request_for(strategy_id, timeframe)
    result = build_strategy_result(run, request, duration_ms=1, series_limit=60)
    payload = to_payload(result)
    assert len(payload.encode("utf-8")) <= 512 * 1024
    assert result.strategy is not None
    assert result.strategy.id == strategy_id
    assert result.chart is not None


@pytest.mark.parametrize(
    "strategy_id,timeframe",
    [
        ("technicalview_no_ai", "4h"),
        ("candlepattern_no_ml", "1h"),
        ("scalp_vwap_pullback", "5m"),
        ("alirezastrategy", "4h"),
    ],
)
def test_strategy_drops_non_scalar_dataframe_attrs(
    strategy_id: str, timeframe: str
) -> None:
    frame = make_frame()
    frame.attrs["raw_unfiltered"] = frame.copy()

    run = run_strategy(
        strategy_id,
        frame,
        timeframe=timeframe,
        symbol="BTCUSDT",
        data_source="fixture",
    )

    assert run.report["status"]
    assert "raw_unfiltered" not in run.df.attrs


def test_worker_path_never_imports_chart_dependencies() -> None:
    import subprocess

    script = """
import sys
sys.path.insert(0, 'src')
import numpy as np
import pandas as pd
from signalo.strategy_core import run_strategy
from signalo.strategy_result_builder import build_strategy_result
from signalo.saas.contracts import ForecastRequest, to_payload
n = 160
index = pd.date_range('2024-01-01', periods=n, freq='h', tz='UTC')
close = 100 * (1 + 0.0015 * np.arange(n) + 0.01 * np.sin(np.arange(n) / 7))
frame = pd.DataFrame({'open_time': index, 'open': close * 0.999, 'high': close * 1.008,
                      'low': close * 0.992, 'close': close, 'volume': np.linspace(10, 30, n)})
frame.attrs['data_source'] = 'fixture'
run = run_strategy('technicalview_no_ai', frame, timeframe='4h', symbol='BTCUSDT',
                   data_source='fixture')
request = ForecastRequest(market='crypto', symbol='BTCUSDT', timeframe='4h',
                          analysis=['technical'], method=['ml'], candles=120,
                          strategy='technicalview_no_ai')
build_strategy_result(run, request, duration_ms=1, series_limit=30)
print(int('matplotlib' in sys.modules), int('PIL' in sys.modules))
"""
    completed = subprocess.run(
        [sys.executable, "-c", script],
        cwd=str(Path(__file__).resolve().parents[1]),
        check=True,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert completed.stdout.strip() == "0 0"
