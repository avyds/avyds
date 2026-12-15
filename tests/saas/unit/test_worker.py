"""Unit tests for the worker state machine using fake streams."""

from __future__ import annotations

import json
import sys
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pandas as pd
import pytest
import requests
from redis.exceptions import RedisError

from signalo.core.data_pipeline import MarketDataUnavailable
from signalo.paths import SAMPLE_CRYPTO_CSV
from signalo.saas import worker as worker_module
from signalo.saas.contracts import ContractError, parse_dlq, parse_result, to_payload
from signalo.saas.settings import Settings
from signalo.saas.streams import StreamMessage
from signalo.saas.worker import Heartbeat, Worker

FIXTURES = Path(__file__).resolve().parents[3] / "contracts" / "v1" / "fixtures"
JOB_PAYLOAD = (FIXTURES / "job-message.valid.json").read_text(encoding="utf-8")


class FakeStreams:
    def __init__(self) -> None:
        self.added: list[tuple[str, str]] = []
        self.dlq: list[str] = []
        self.ack_calls: list[tuple[str, str, str]] = []
        self.heartbeat_calls: list[tuple[str, int]] = []
        self.ensure_calls: list[tuple[str, str]] = []
        self.claim_messages: list[StreamMessage] = []
        self.read_messages: list[StreamMessage] = []
        self.add_error: Exception | None = None
        self.add_fail_on_call: int | None = None
        self.dlq_error: Exception | None = None
        self.ack_error: Exception | None = None
        self.closed = False

    def add(self, stream: str, payload: str) -> str:
        self.add_calls = getattr(self, "add_calls", 0) + 1
        if (
            self.add_fail_on_call is not None
            and self.add_calls == self.add_fail_on_call
        ):
            raise self.add_error or RedisError("add failed")
        self.added.append((stream, payload))
        return f"{len(self.added)}-0"

    def add_dlq(self, payload: str) -> str:
        if self.dlq_error is not None:
            raise self.dlq_error
        self.dlq.append(payload)
        return f"{len(self.dlq)}-0"

    def ack(self, stream: str, group: str, message_id: str) -> int:
        self.ack_calls.append((stream, group, message_id))
        if self.ack_error is not None:
            raise self.ack_error
        return 1

    def heartbeat(self, key: str, ttl_seconds: int) -> None:
        self.heartbeat_calls.append((key, ttl_seconds))

    def ensure_group(self, stream: str, group: str) -> None:
        self.ensure_calls.append((stream, group))

    def claim(self, *args: Any, **kwargs: Any) -> list[StreamMessage]:
        return list(self.claim_messages)

    def read_group(self, *args: Any, **kwargs: Any) -> list[StreamMessage]:
        return list(self.read_messages)

    def close(self) -> None:
        self.closed = True


def _settings(**overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "redis_url": "redis://localhost:6379/0",
        "data_mode": "fixture",
        "fixture_csv": SAMPLE_CRYPTO_CSV,
        "news_mode": "off",
        "heartbeat_interval_seconds": 10,
    }
    values.update(overrides)
    return Settings(**values)


def _forecast_result(*, duration_ms: int = 10):
    from signalo.saas.contracts import (
        ForecastMeta,
        ForecastResult,
        ForecastSeries,
        IndicatorsLatest,
        Levels,
        Models,
        PriceInfo,
        QualityGate,
        Risk,
        SeriesIndicators,
        Signal,
    )

    return ForecastResult(
        schemaVersion="forecast.v1",
        meta=ForecastMeta(
            engineVersion="2.0.0",
            createdAt="2026-11-12T12:00:00Z",
            market="crypto",
            symbol="BTCUSDT",
            timeframe="4h",
            session="utc",
            analysis=["technical"],
            methods=["ml"],
            dataSource="fixture",
            candlesRequested=500,
            candlesUsed=500,
            durationMs=duration_ms,
        ),
        price=PriceInfo(current=100.0, target=101.0, changePct=1.0),
        series=ForecastSeries(
            limit=300,
            totalCandles=0,
            truncated=False,
            candles=[],
            indicators=SeriesIndicators(
                ema12=[],
                ema26=[],
                bbUpper=[],
                bbLower=[],
            ),
        ),
        indicatorsLatest=IndicatorsLatest(
            ema12=None,
            ema26=None,
            macd=None,
            rsi14=None,
            atr14=None,
            bbWidth=None,
            channelPos=None,
        ),
        levels=Levels(support=[], resistance=[], pivot=100.0),
        signal=Signal(
            operation="stayout",
            confidencePct=0.0,
            riskReward=0.0,
            entry=100.0,
            stopLoss=100.0,
            takeProfits=[],
            suggestedLeverage=1.0,
            appliedLeverage=1.0,
        ),
        risk=Risk(level="medium", riskPerUnit=0.0, notes=[]),
        models=Models(accepted=[], rejected=[], items=[]),
        qualityGate=QualityGate(
            usedModels=0,
            totalModels=0,
            allPassed=False,
            policy="only explicit passed=true models enter target ensemble",
        ),
        warnings=[],
    )


def _install_fakes(
    monkeypatch: pytest.MonkeyPatch,
    *,
    compute_error: Exception | None = None,
    build_error: Exception | None = None,
) -> None:
    df = pd.DataFrame({"close": [100.0]})

    def fake_load(params, fixture_csv=None, **kwargs):
        return df, "fixture"

    def fake_compute(df, params, **kwargs):
        if compute_error is not None:
            raise compute_error
        return {"current_price": 100.0, "target_price": 101.0}

    def fake_build(*args, **kwargs):
        if build_error is not None:
            raise build_error
        return _forecast_result()

    monkeypatch.setattr(worker_module, "load_candles", fake_load)
    monkeypatch.setattr(worker_module, "compute_forecast", fake_compute)
    monkeypatch.setattr(worker_module, "build_forecast_result", fake_build)


def _message(payload: str | None, message_id: str = "1-0") -> StreamMessage:
    fields = {} if payload is None else {"payload": payload}
    return StreamMessage(id=message_id, payload=payload, fields=fields)


def _statuses(streams: FakeStreams) -> list[str]:
    return [parse_result(payload).status for _, payload in streams.added]


def test_strategy_job_publishes_running_and_strategy_result(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import numpy as np

    index = pd.date_range("2024-01-01", periods=220, freq="h", tz="UTC")
    close = 100 * (1 + 0.0015 * np.arange(220) + 0.012 * np.sin(np.arange(220) / 7))
    frame = pd.DataFrame(
        {
            "open_time": index,
            "open": close * 0.999,
            "high": close * 1.008,
            "low": close * 0.992,
            "close": close,
            "volume": np.linspace(10, 30, 220),
        }
    )
    frame.attrs["data_source"] = "fixture"

    monkeypatch.setattr(
        worker_module,
        "load_candles",
        lambda params, fixture_csv=None, **kwargs: (frame, "fixture"),
    )

    payload = json.loads(JOB_PAYLOAD)
    payload["request"]["strategy"] = "technicalview_no_ai"
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    assert worker.process_message(_message(json.dumps(payload))) is True

    assert _statuses(streams) == ["RUNNING", "OK"]
    result = parse_result(streams.added[1][1]).result
    assert result is not None
    assert result.strategy is not None
    assert result.strategy.id == "technicalview_no_ai"
    assert result.chart is not None
    assert "matplotlib" not in sys.modules


def test_strategy_success_duration_includes_compute_time(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import numpy as np

    index = pd.date_range("2024-01-01", periods=220, freq="h", tz="UTC")
    close = 100 * (1 + 0.0015 * np.arange(220) + 0.012 * np.sin(np.arange(220) / 7))
    frame = pd.DataFrame(
        {
            "open_time": index,
            "open": close * 0.999,
            "high": close * 1.008,
            "low": close * 0.992,
            "close": close,
            "volume": np.linspace(10, 30, 220),
        }
    )
    frame.attrs["data_source"] = "fixture"

    monkeypatch.setattr(
        worker_module,
        "load_candles",
        lambda params, fixture_csv=None, **kwargs: (frame, "fixture"),
    )
    real_run_strategy = worker_module.run_strategy

    def slow_run_strategy(*args: Any, **kwargs: Any):
        time.sleep(0.08)
        return real_run_strategy(*args, **kwargs)

    monkeypatch.setattr(worker_module, "run_strategy", slow_run_strategy)

    payload = json.loads(JOB_PAYLOAD)
    payload["request"]["strategy"] = "technicalview_no_ai"
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    assert worker.process_message(_message(json.dumps(payload))) is True

    envelope = parse_result(streams.added[1][1])
    assert envelope.result is not None
    assert envelope.durationMs >= 50
    assert envelope.result.meta.durationMs >= 50
    assert envelope.result.meta.durationMs == envelope.durationMs


def test_forecast_success_duration_includes_compute_time(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    fake_compute = worker_module.compute_forecast

    def slow_compute(*args: Any, **kwargs: Any):
        time.sleep(0.08)
        return fake_compute(*args, **kwargs)

    def fake_build(_legacy, _df, _request, *, duration_ms, **_kwargs):
        return _forecast_result(duration_ms=duration_ms)

    monkeypatch.setattr(worker_module, "compute_forecast", slow_compute)
    monkeypatch.setattr(worker_module, "build_forecast_result", fake_build)
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    assert worker.process_message(_message(JOB_PAYLOAD)) is True

    envelope = parse_result(streams.added[1][1])
    assert envelope.result is not None
    assert envelope.durationMs >= 50
    assert envelope.result.meta.durationMs >= 50
    assert envelope.result.meta.durationMs == envelope.durationMs


def test_success_publishes_running_and_ok_then_acks(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    assert worker.process_message(_message(JOB_PAYLOAD)) is True

    assert _statuses(streams) == ["RUNNING", "OK"]
    assert len(streams.added) == 2
    assert streams.added[0][0] == "forecast:results"
    assert [call[2] for call in streams.ack_calls] == ["1-0"]
    ok = parse_result(streams.added[1][1])
    assert ok.jobId == "00000000-0000-4000-8000-000000000001"
    assert ok.result is not None


def test_malformed_json_goes_to_dlq_and_is_acked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    worker.process_message(_message("{not-json"))

    assert streams.added == []
    assert len(streams.dlq) == 1
    entry = parse_dlq(streams.dlq[0])
    assert entry.sourceStream == "forecast:jobs"
    assert entry.sourceId == "1-0"
    assert entry.reason == "malformed JSON payload"
    assert entry.originalPayload == "{not-json"
    assert [call[2] for call in streams.ack_calls] == ["1-0"]


def test_empty_payload_goes_to_dlq_and_is_acked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    worker.process_message(_message(None))

    assert streams.added == []
    assert len(streams.dlq) == 1
    assert parse_dlq(streams.dlq[0]).reason == "empty payload"
    assert len(streams.ack_calls) == 1


def test_invalid_job_goes_to_dlq_without_running(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)
    payload = json.loads(JOB_PAYLOAD)
    payload["schemaVersion"] = "job.v2"

    worker.process_message(_message(json.dumps(payload)))

    assert streams.added == []
    entry = parse_dlq(streams.dlq[0])
    assert entry.reason == "contract validation failed"
    assert entry.originalPayload == json.dumps(payload)
    assert len(streams.ack_calls) == 1


@pytest.mark.parametrize(
    ("error", "code", "retryable"),
    [
        (requests.exceptions.Timeout("slow"), "UPSTREAM_TIMEOUT", True),
        (
            requests.exceptions.ConnectionError("down"),
            "DATA_UNAVAILABLE",
            True,
        ),
        (
            MarketDataUnavailable("All crypto candle sources failed"),
            "DATA_UNAVAILABLE",
            True,
        ),
        (ValueError("INSUFFICIENT_DATA"), "INVALID_DATA", False),
        (ValueError("INVALID_NEWS_MODE"), "INVALID_DATA", False),
        (ValueError("boom"), "COMPUTE_ERROR", True),
        (RuntimeError("boom"), "COMPUTE_ERROR", True),
        (ContractError("bad result"), "CONTRACT_ERROR", False),
    ],
)
def test_compute_errors_publish_error_and_ack(
    monkeypatch: pytest.MonkeyPatch,
    error: Exception,
    code: str,
    retryable: bool,
) -> None:
    _install_fakes(monkeypatch, compute_error=error)
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    worker.process_message(_message(JOB_PAYLOAD))

    assert _statuses(streams) == ["RUNNING", "ERROR"]
    envelope = parse_result(streams.added[1][1])
    assert envelope.error is not None
    assert envelope.error.code == code
    assert envelope.error.retryable is retryable
    assert "boom" not in envelope.error.message
    assert "slow" not in envelope.error.message
    assert len(streams.ack_calls) == 1


def test_pydantic_validation_error_maps_to_contract_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    # Returning None makes the ResultEnvelope validation fail inside the
    # result stage.
    monkeypatch.setattr(
        worker_module,
        "build_forecast_result",
        lambda *args, **kwargs: None,
    )
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    worker.process_message(_message(JOB_PAYLOAD))

    envelope = parse_result(streams.added[1][1])
    assert envelope.error is not None
    assert envelope.error.code == "CONTRACT_ERROR"
    assert envelope.error.retryable is False
    assert len(streams.ack_calls) == 1


def test_result_too_large_is_not_retryable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from signalo.saas.result_builder import ResultTooLargeError

    _install_fakes(
        monkeypatch,
        build_error=ResultTooLargeError("too big"),
    )
    streams = FakeStreams()
    worker = Worker(_settings(), streams=streams)

    worker.process_message(_message(JOB_PAYLOAD))

    envelope = parse_result(streams.added[1][1])
    assert envelope.error is not None
    assert envelope.error.code == "RESULT_TOO_LARGE"
    assert envelope.error.retryable is False
    assert len(streams.ack_calls) == 1


def test_result_write_failure_leaves_message_unacked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    streams.add_fail_on_call = 2
    streams.add_error = RedisError("write failed")
    worker = Worker(_settings(), streams=streams)

    with pytest.raises(RedisError):
        worker.process_message(_message(JOB_PAYLOAD))

    assert _statuses(streams) == ["RUNNING"]
    assert streams.ack_calls == []


def test_running_write_failure_leaves_message_unacked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    streams.add_fail_on_call = 1
    streams.add_error = RedisError("write failed")
    worker = Worker(_settings(), streams=streams)

    with pytest.raises(RedisError):
        worker.process_message(_message(JOB_PAYLOAD))

    assert streams.added == []
    assert streams.ack_calls == []


def test_dlq_write_failure_leaves_message_unacked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    streams.dlq_error = RedisError("dlq failed")
    worker = Worker(_settings(), streams=streams)

    with pytest.raises(RedisError):
        worker.process_message(_message("{bad-json"))

    assert streams.added == []
    assert streams.ack_calls == []


def test_ack_failure_propagates_after_result_is_written(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    streams.ack_error = RedisError("ack failed")
    worker = Worker(_settings(), streams=streams)

    with pytest.raises(RedisError):
        worker.process_message(_message(JOB_PAYLOAD))

    assert _statuses(streams) == ["RUNNING", "OK"]
    assert len(streams.ack_calls) == 1


def test_heartbeat_beat_once_writes_key_and_ttl() -> None:
    streams = FakeStreams()
    heartbeat = Heartbeat(streams, "hb:key", 30, 10)

    heartbeat.beat_once()

    assert streams.heartbeat_calls == [("hb:key", 30)]


def test_heartbeat_survives_redis_errors() -> None:
    class FailingStreams(FakeStreams):
        def heartbeat(self, key: str, ttl_seconds: int) -> None:
            raise RedisError("down")

    heartbeat = Heartbeat(FailingStreams(), "hb:key", 30, 1)
    heartbeat.beat_once()

    # No exception escaped.


def test_heartbeat_thread_keeps_beating_until_stopped() -> None:
    streams = FakeStreams()
    heartbeat = Heartbeat(streams, "hb:key", 30, 1)
    heartbeat.interval_seconds = 0.01
    heartbeat.start()
    time.sleep(0.05)
    heartbeat.stop()

    assert len(streams.heartbeat_calls) >= 2


def test_run_once_reads_and_processes_one_message(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    streams.read_messages = [_message(JOB_PAYLOAD)]
    worker = Worker(_settings(), streams=streams)

    assert worker.run_once(block_ms=1) == 1

    assert (streams.ensure_calls[0]) == (
        "forecast:jobs",
        "forecast-workers",
    )
    assert _statuses(streams) == ["RUNNING", "OK"]
    assert len(streams.ack_calls) == 1


def test_run_once_claims_pending_before_reading_new_messages(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    streams = FakeStreams()
    streams.claim_messages = [_message(JOB_PAYLOAD)]
    streams.read_messages = [_message("{should-not-read}")]
    worker = Worker(_settings(claim_idle_ms=0), streams=streams)

    assert worker.run_once(block_ms=1) == 1

    assert _statuses(streams) == ["RUNNING", "OK"]
    assert len(streams.ack_calls) == 1


def test_run_forever_exits_cleanly_when_stop_event_is_set(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _install_fakes(monkeypatch)
    stop = threading.Event()

    class StoppingStreams(FakeStreams):
        def read_group(self, *args: Any, **kwargs: Any) -> list[StreamMessage]:
            stop.set()
            return []

    streams = StoppingStreams()
    worker = Worker(_settings(), streams=streams)
    thread = threading.Thread(
        target=worker.run_forever,
        kwargs={"stop_event": stop},
    )
    thread.start()
    thread.join(timeout=3)

    assert not thread.is_alive()
    assert streams.closed is True
    assert streams.heartbeat_calls
