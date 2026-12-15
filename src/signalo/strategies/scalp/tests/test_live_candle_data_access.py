from __future__ import annotations

import json

import pandas as pd

from signalo.strategies.scalp.common import data_access
from signalo.strategies.scalp.common.models import DetectionStatus, SignalType, TradeSignal
from signalo.strategies.scalp.common.output import build_output_bundle


def _raw_frame(include_current=True):
    now = pd.Timestamp.now(tz="UTC").floor("5min")
    count = 51 if include_current else 50
    latest = now if include_current else now - pd.Timedelta(minutes=5)
    times = [latest - pd.Timedelta(minutes=5 * i) for i in range(count - 1, -1, -1)]
    rows = []
    price = 100.0
    for i, timestamp in enumerate(times):
        open_price = price
        close_price = price + 0.1
        rows.append({
            "open_time": timestamp,
            "open": open_price,
            "high": max(open_price, close_price) + 0.2,
            "low": min(open_price, close_price) - 0.2,
            "close": close_price,
            "volume": 10.0 + i,
        })
        price = close_price
    return pd.DataFrame(rows)


def test_live_scalp_data_contains_requested_closed_bars_plus_current(monkeypatch):
    raw = _raw_frame(include_current=True)
    monkeypatch.setattr(data_access, "_fetch_raw", lambda *args, **kwargs: raw.copy())

    df = data_access.fetch_scalp_ohlcv("BTCUSDT", "5m", 50)

    assert len(df) == 51
    assert df.attrs["closed_candles_used"] == 50
    assert df.attrs["open_candle_included"] is True
    assert pd.Timestamp(df.attrs["open_candle_timestamp"]) == df["open_time"].iloc[-1]
    assert df["open_time"].is_monotonic_increasing


def test_live_scalp_data_does_not_require_an_open_bar_to_return_closed_history(monkeypatch):
    raw = _raw_frame(include_current=False)
    monkeypatch.setattr(data_access, "_fetch_raw", lambda *args, **kwargs: raw.copy())

    df = data_access.fetch_scalp_ohlcv("BTCUSDT", "5m", 50)

    assert len(df) == 50
    assert df.attrs["open_candle_included"] is False
    assert df.attrs["open_candle_timestamp"] is None


def test_closed_fetch_remains_closed_for_backtests(monkeypatch):
    raw = _raw_frame(include_current=True)
    monkeypatch.setattr(data_access, "_fetch_raw", lambda *args, **kwargs: raw.copy())

    df = data_access.fetch_closed_ohlcv("BTCUSDT", "5m", 50)

    assert len(df) == 50
    assert df.attrs["open_candle_included"] is False
    assert df["open_time"].iloc[-1] < raw["open_time"].iloc[-1]


def test_live_candle_state_is_written_to_json_csv_and_chart(tmp_path):
    df = _raw_frame(include_current=True).tail(50).reset_index(drop=True)
    df.attrs.update({
        "open_candle_included": True,
        "open_candle_timestamp": str(df["open_time"].iloc[-1]),
        "closed_candles_used": len(df) - 1,
        "candles_received": len(df),
    })
    signal = TradeSignal(signal=SignalType.NO_SIGNAL, status=DetectionStatus.NO_SIGNAL)

    result = build_output_bundle(
        df=df,
        signal=signal,
        symbol="BTCUSDT",
        timeframe="5m",
        strategy_name="test",
        strategy_version="test",
        analysis_candles=49,
        chart_candles=20,
        data_source="binance",
        output_dir=tmp_path,
    )

    payload = json.loads((tmp_path / (result["run_id"] + ".json")).read_text())
    assert payload["run"]["open_candle_included"] is True
    assert payload["run"]["closed_candles_used"] == 49
    assert payload["candle_state"]["open_candle_timestamp"] == df.attrs["open_candle_timestamp"]
    assert (tmp_path / (result["run_id"] + ".png")).stat().st_size > 100
    csv = pd.read_csv(tmp_path / (result["run_id"] + ".csv"))
    assert csv["candle_state"].iloc[-1] == "OPEN_FORMING"
