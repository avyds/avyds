"""Integration tests for the worker against a real Redis instance."""

from __future__ import annotations

import json
import os
import uuid
from pathlib import Path
from typing import Any

import pytest
import redis

from signalo.paths import SAMPLE_CRYPTO_CSV
from signalo.saas.contracts import parse_dlq, parse_result
from signalo.saas.settings import Settings
from signalo.saas.streams import StreamsClient
from signalo.saas.worker import Worker

REDIS_URL = os.environ.get("TEST_REDIS_URL")
if not REDIS_URL:
    pytest.skip(
        "TEST_REDIS_URL is not set; integration tests require a real Redis",
        allow_module_level=True,
    )

FIXTURES = Path(__file__).resolve().parents[3] / "contracts" / "v1" / "fixtures"

pytestmark = pytest.mark.integration


@pytest.fixture
def redis_client():
    client = redis.Redis.from_url(REDIS_URL, decode_responses=True)
    try:
        client.ping()
    except Exception as exc:
        client.close()
        pytest.skip(
            f"Redis at TEST_REDIS_URL is not reachable ({type(exc).__name__})"
        )
    yield client
    client.close()


@pytest.fixture
def namespace(redis_client):
    prefix = f"t04:{uuid.uuid4().hex}"
    yield prefix
    keys = list(redis_client.scan_iter(match=f"{prefix}*"))
    if keys:
        redis_client.delete(*keys)


def _settings(namespace: str, **overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "redis_url": REDIS_URL,
        "jobs_stream": f"{namespace}:jobs",
        "results_stream": f"{namespace}:results",
        "dlq_stream": f"{namespace}:dlq",
        "consumer_group": f"{namespace}:group",
        "consumer_name": f"{namespace}:worker",
        "heartbeat_key": f"{namespace}:heartbeat",
        "block_ms": 50,
        "claim_idle_ms": 60000,
        "claim_interval_seconds": 30,
        "heartbeat_ttl_seconds": 30,
        "heartbeat_interval_seconds": 10,
        "data_mode": "fixture",
        "fixture_csv": SAMPLE_CRYPTO_CSV,
        "news_mode": "off",
        "news_timeout_seconds": 1.0,
        "result_series_limit": 300,
        "max_result_bytes": 524288,
        "log_level": "INFO",
    }
    values.update(overrides)
    return Settings(**values)


def _job_payload(job_id: str | None = None, candles: int = 120) -> str:
    payload = json.loads(
        (FIXTURES / "job-message.valid.json").read_text(encoding="utf-8")
    )
    if job_id is not None:
        payload["jobId"] = job_id
    payload["request"]["candles"] = candles
    payload["request"]["analysis"] = ["technical"]
    payload["request"]["method"] = ["ml"]
    return json.dumps(payload, separators=(",", ":"))


def _stream_payloads(client, stream: str) -> list[str]:
    return [
        fields["payload"]
        for _message_id, fields in client.xrange(stream)
    ]


def _pending_count(client, stream: str, group: str) -> int:
    info = client.xpending(stream, group)
    if isinstance(info, dict):
        return int(info.get("pending", 0))
    return int(info[0])


def _run_once(settings: Settings) -> int:
    client = StreamsClient.from_url(
        settings.redis_url,
        dlq_stream=settings.dlq_stream,
    )
    worker = Worker(settings, streams=client)
    try:
        return worker.run_once(block_ms=10)
    finally:
        worker.close()


def test_ensure_group_is_idempotent(redis_client) -> None:
    namespace = f"t04:{uuid.uuid4().hex}"
    stream = f"{namespace}:jobs"
    group = f"{namespace}:group"
    client = StreamsClient.from_url(REDIS_URL, dlq_stream=f"{namespace}:dlq")
    try:
        client.ensure_group(stream, group)
        client.ensure_group(stream, group)
        groups = redis_client.xinfo_groups(stream)
        assert [item["name"] for item in groups] == [group]
    finally:
        client.close()
        keys = list(redis_client.scan_iter(match=f"{namespace}*"))
        if keys:
            redis_client.delete(*keys)


def test_job_fixture_runs_from_jobs_to_results(
    redis_client,
    namespace: str,
) -> None:
    settings = _settings(namespace)
    producer = StreamsClient.from_url(
        settings.redis_url,
        dlq_stream=settings.dlq_stream,
    )
    try:
        producer.add(settings.jobs_stream, _job_payload())
        assert _run_once(settings) == 1
    finally:
        producer.close()

    envelopes = [
        parse_result(payload)
        for payload in _stream_payloads(redis_client, settings.results_stream)
    ]
    assert [envelope.status for envelope in envelopes] == ["RUNNING", "OK"]
    assert envelopes[0].durationMs == 0
    assert envelopes[1].result is not None
    assert envelopes[1].result.schemaVersion == "forecast.v1"
    assert envelopes[1].jobId == "00000000-0000-4000-8000-000000000001"
    assert _pending_count(
        redis_client,
        settings.jobs_stream,
        settings.consumer_group,
    ) == 0


def test_acked_jobs_are_trimmed_when_nothing_is_pending(
    redis_client,
    namespace: str,
) -> None:
    settings = _settings(namespace, jobs_trim_every=1)
    producer = StreamsClient.from_url(
        settings.redis_url,
        dlq_stream=settings.dlq_stream,
    )
    try:
        producer.add(settings.jobs_stream, _job_payload())
        assert _run_once(settings) == 1
    finally:
        producer.close()

    # The single entry was delivered, ACKed and is now provably safe to trim.
    assert redis_client.xlen(settings.jobs_stream) == 0
    assert redis_client.xlen(settings.results_stream) == 2


def test_claim_after_crash_processes_pending_message(
    redis_client,
    namespace: str,
) -> None:
    settings = _settings(
        namespace,
        consumer_name=f"{namespace}:rescuer",
        claim_idle_ms=0,
    )
    producer = StreamsClient.from_url(
        settings.redis_url,
        dlq_stream=settings.dlq_stream,
    )
    try:
        producer.ensure_group(
            settings.jobs_stream,
            settings.consumer_group,
        )
        producer.add(settings.jobs_stream, _job_payload())
        crashed = producer.read_group(
            settings.jobs_stream,
            settings.consumer_group,
            f"{namespace}:crashed",
            count=1,
            block_ms=10,
        )
        assert len(crashed) == 1
        assert _pending_count(
            redis_client,
            settings.jobs_stream,
            settings.consumer_group,
        ) == 1
        assert _run_once(settings) == 1
    finally:
        producer.close()

    statuses = [
        parse_result(payload).status
        for payload in _stream_payloads(redis_client, settings.results_stream)
    ]
    assert statuses == ["RUNNING", "OK"]
    assert _pending_count(
        redis_client,
        settings.jobs_stream,
        settings.consumer_group,
    ) == 0


def test_malformed_payload_goes_to_dlq_and_is_acked(
    redis_client,
    namespace: str,
) -> None:
    settings = _settings(namespace)
    producer = StreamsClient.from_url(
        settings.redis_url,
        dlq_stream=settings.dlq_stream,
    )
    raw_payload = "{this is not json"
    try:
        producer.add(settings.jobs_stream, raw_payload)
        source_id = redis_client.xrange(settings.jobs_stream)[0][0]
        assert _run_once(settings) == 1
    finally:
        producer.close()

    entries = redis_client.xrange(settings.dlq_stream)
    assert len(entries) == 1
    entry = parse_dlq(entries[0][1]["payload"])
    assert entry.schemaVersion == "dlq.v1"
    assert entry.sourceStream == settings.jobs_stream
    assert entry.sourceId == source_id
    assert entry.originalPayload == raw_payload
    assert entry.reason == "malformed JSON payload"
    assert _stream_payloads(redis_client, settings.results_stream) == []
    assert _pending_count(
        redis_client,
        settings.jobs_stream,
        settings.consumer_group,
    ) == 0


def test_duplicate_delivery_does_not_crash_worker(
    redis_client,
    namespace: str,
) -> None:
    settings = _settings(namespace)
    payload = _job_payload(job_id="duplicate-job-id")
    producer = StreamsClient.from_url(
        settings.redis_url,
        dlq_stream=settings.dlq_stream,
    )
    try:
        producer.add(settings.jobs_stream, payload)
        producer.add(settings.jobs_stream, payload)
        assert _run_once(settings) == 1
        assert _run_once(settings) == 1
    finally:
        producer.close()

    envelopes = [
        parse_result(item)
        for item in _stream_payloads(redis_client, settings.results_stream)
    ]
    assert [envelope.status for envelope in envelopes] == [
        "RUNNING",
        "OK",
        "RUNNING",
        "OK",
    ]
    assert {envelope.jobId for envelope in envelopes} == {"duplicate-job-id"}
    assert _pending_count(
        redis_client,
        settings.jobs_stream,
        settings.consumer_group,
    ) == 0


def test_worker_writes_no_files(
    redis_client,
    namespace: str,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = _settings(namespace)
    producer = StreamsClient.from_url(
        settings.redis_url,
        dlq_stream=settings.dlq_stream,
    )
    try:
        producer.add(settings.jobs_stream, _job_payload())
        monkeypatch.chdir(tmp_path)
        assert _run_once(settings) == 1
    finally:
        producer.close()

    files = [
        path
        for path in tmp_path.rglob("*")
        if path.is_file() and "__pycache__" not in path.parts
    ]
    assert files == []
    statuses = [
        parse_result(item).status
        for item in _stream_payloads(redis_client, settings.results_stream)
    ]
    assert statuses == ["RUNNING", "OK"]
