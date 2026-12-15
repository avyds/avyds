from unittest.mock import patch
import pandas as pd

from signalo.core.data_pipeline import CandleCrawler, _normalise_ohlcv


def test_binance_millisecond_timestamp_and_latest_limit():
    rows = []
    for i in range(1, 1201):
        ts = 1_700_000_000_000 + i * 3_600_000
        rows.append([ts, "1", "2", "0.5", "1.5", "10", ts + 3_599_999, "15", 1, "5", "7", "0"])

    class Response:
        def raise_for_status(self):
            pass
        def json(self):
            return rows

    with patch("signalo.core.data_pipeline.requests.get", return_value=Response()):
        df = CandleCrawler().get_crypto_klines("BTCUSDT", "1h", total_candles=300)

    assert len(df) == 300
    assert df.open_time.iloc[0].year >= 2023
    assert df.open_time.is_monotonic_increasing
    assert df.open_time.iloc[-1] == pd.to_datetime(rows[-1][0], unit="ms", utc=True)


def test_second_and_iso_timestamps_are_supported():
    df = _normalise_ohlcv(pd.DataFrame({
        "open_time": [1_700_000_000, "2023-11-14T23:13:20Z"],
        "open": [1, 2], "high": [2, 3], "low": [0, 1],
        "close": [1.5, 2.5], "volume": [10, 20],
    }))
    assert df.open_time.iloc[0].year == 2023
    assert df.open_time.iloc[1].year == 2023


if __name__ == "__main__":
    test_binance_millisecond_timestamp_and_latest_limit()
    test_second_and_iso_timestamps_are_supported()
    print("candle fix tests passed")
