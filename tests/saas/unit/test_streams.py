"""Unit tests for the Redis Streams wrapper using a fake client."""

from __future__ import annotations

from typing import Any

import pytest
from redis.exceptions import ResponseError

from signalo.saas.streams import StreamsClient


class FakeRedis:
    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.group_error: Exception | None = None
        self.read_response: Any = None
        self.claim_response: Any = None
        self.values: dict[str, Any] = {}
        self.ping_result = True
        self.closed = False

    def xgroup_create(self, **kwargs: Any) -> bool:
        self.calls.append(("xgroup_create", kwargs))
        if self.group_error is not None:
            raise self.group_error
        return True

    def xadd(self, stream: str, fields: dict[str, str]) -> str:
        self.calls.append(("xadd", {"stream": stream, "fields": fields}))
        return "1730000000000-0"

    def xreadgroup(self, **kwargs: Any) -> Any:
        self.calls.append(("xreadgroup", kwargs))
        return self.read_response

    def xautoclaim(self, **kwargs: Any) -> Any:
        self.calls.append(("xautoclaim", kwargs))
        return self.claim_response

    def xack(self, stream: str, group: str, message_id: str) -> int:
        self.calls.append(
            (
                "xack",
                {"stream": stream, "group": group, "message_id": message_id},
            )
        )
        return 1

    def set(self, key: str, value: str, ex: int) -> bool:
        self.calls.append(("set", {"key": key, "value": value, "ex": ex}))
        self.values[key] = value
        return True

    def get(self, key: str) -> Any:
        self.calls.append(("get", {"key": key}))
        return self.values.get(key)

    def ping(self) -> bool:
        self.calls.append(("ping", {}))
        return self.ping_result

    def close(self) -> None:
        self.calls.append(("close", {}))
        self.closed = True


def test_add_uses_a_single_payload_field() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake, dlq_stream="custom:dlq")

    message_id = client.add("jobs", '{"a":1}')

    assert message_id == "1730000000000-0"
    name, kwargs = fake.calls[-1]
    assert name == "xadd"
    assert kwargs == {"stream": "jobs", "fields": {"payload": '{"a":1}'}}


def test_ensure_group_creates_from_zero_with_mkstream() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake)

    client.ensure_group("jobs", "workers")

    name, kwargs = fake.calls[-1]
    assert name == "xgroup_create"
    assert kwargs == {
        "name": "jobs",
        "groupname": "workers",
        "id": "0",
        "mkstream": True,
    }


def test_ensure_group_ignores_busygroup() -> None:
    fake = FakeRedis()
    fake.group_error = ResponseError(
        "BUSYGROUP Consumer Group name already exists"
    )
    client = StreamsClient(fake)

    client.ensure_group("jobs", "workers")

    assert fake.calls[-1][0] == "xgroup_create"


def test_ensure_group_raises_other_redis_errors() -> None:
    fake = FakeRedis()
    fake.group_error = ResponseError("WRONGTYPE invalid type")
    client = StreamsClient(fake)

    with pytest.raises(ResponseError, match="WRONGTYPE"):
        client.ensure_group("jobs", "workers")


def test_read_group_parses_payload_and_missing_payload() -> None:
    fake = FakeRedis()
    fake.read_response = {
        "jobs": [
            ("1-0", {"payload": "hello"}),
            ("2-0", {"other": "value"}),
            ("3-0", {"payload": b"bytes"}),
        ]
    }
    client = StreamsClient(fake)

    messages = client.read_group(
        "jobs",
        "workers",
        "worker-1",
        count=3,
        block_ms=25,
    )

    assert [message.id for message in messages] == ["1-0", "2-0", "3-0"]
    assert messages[0].payload == "hello"
    assert messages[1].payload is None
    assert messages[1].fields == {"other": "value"}
    assert messages[2].payload == "bytes"

    name, kwargs = fake.calls[-1]
    assert name == "xreadgroup"
    assert kwargs == {
        "groupname": "workers",
        "consumername": "worker-1",
        "streams": {"jobs": ">"},
        "count": 3,
        "block": 25,
    }


def test_read_group_without_block_omits_block_argument() -> None:
    fake = FakeRedis()
    fake.read_response = None
    client = StreamsClient(fake)

    assert client.read_group("jobs", "g", "c", block_ms=None) == []
    _, kwargs = fake.calls[-1]
    assert "block" not in kwargs


def test_read_group_normalizes_list_of_stream_pairs() -> None:
    fake = FakeRedis()
    # redis-py 8 returns a list of [stream, entries] pairs.
    fake.read_response = [
        ["jobs", [("4-0", {"payload": "hello"}), ("5-0", {"x": "1"})]],
    ]
    client = StreamsClient(fake)

    messages = client.read_group("jobs", "g", "c", block_ms=1)

    assert [message.id for message in messages] == ["4-0", "5-0"]
    assert [message.payload for message in messages] == ["hello", None]


def test_claim_normalizes_standard_xautoclaim_response() -> None:
    fake = FakeRedis()
    fake.claim_response = [
        "0-0",
        [("10-0", {"payload": "first"}), ("11-0", {"payload": "second"})],
        [],
    ]
    client = StreamsClient(fake)

    messages = client.claim(
        "jobs",
        "workers",
        "worker-1",
        min_idle_ms=0,
        count=2,
    )

    assert [message.id for message in messages] == ["10-0", "11-0"]
    assert [message.payload for message in messages] == ["first", "second"]
    _, kwargs = fake.calls[-1]
    assert kwargs["min_idle_time"] == 0
    assert kwargs["start_id"] == "0-0"
    assert kwargs["count"] == 2


def test_claim_normalizes_legacy_tuple_and_list_field_shapes() -> None:
    fake = FakeRedis()
    fake.claim_response = (
        "0-0",
        [["12-0", ["payload", "legacy"]]],
    )
    client = StreamsClient(fake)

    messages = client.claim("jobs", "g", "c", 10)

    assert len(messages) == 1
    assert messages[0].id == "12-0"
    assert messages[0].payload == "legacy"


def test_claim_accepts_direct_entry_list_and_empty_response() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake)

    fake.claim_response = [("13-0", {"payload": "direct"})]
    assert [m.payload for m in client.claim("jobs", "g", "c", 0)] == [
        "direct"
    ]

    fake.claim_response = None
    assert client.claim("jobs", "g", "c", 0) == []


def test_ack_returns_integer() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake)

    assert client.ack("jobs", "workers", "1-0") == 1
    assert fake.calls[-1] == (
        "xack",
        {"stream": "jobs", "group": "workers", "message_id": "1-0"},
    )


def test_heartbeat_sets_timestamp_with_ttl() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake)

    client.heartbeat("heartbeat:key", 30)

    name, kwargs = fake.calls[-1]
    assert name == "set"
    assert kwargs["key"] == "heartbeat:key"
    assert kwargs["ex"] == 30
    assert kwargs["value"].endswith("Z")


def test_add_dlq_uses_configured_stream_and_get_decodes() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake, dlq_stream="forecast:dlq")

    client.add_dlq("payload")
    _, kwargs = fake.calls[-1]
    assert kwargs["stream"] == "forecast:dlq"

    fake.values["k"] = b"value"
    assert client.get("k") == "value"
    assert client.get("missing") is None


def test_ping_and_close() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake)

    assert client.ping() is True
    client.close()
    assert fake.closed is True
