"""Unit tests for the Redis Streams wrapper using a fake client."""

from __future__ import annotations

from typing import Any

import pytest
from redis.exceptions import ResponseError

from signalo.saas.streams import StreamTrimmer, StreamsClient


class FakeRedis:
    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.group_error: Exception | None = None
        self.read_response: Any = None
        self.claim_response: Any = None
        self.pending_response: Any = [0, None, None, None]
        self.groups_response: Any = []
        self.pending_error: Exception | None = None
        self.trim_error: Exception | None = None
        self.trim_result = 1
        self.lengths: dict[str, int] = {}
        self.values: dict[str, Any] = {}
        self.ping_result = True
        self.closed = False

    def xgroup_create(self, **kwargs: Any) -> bool:
        self.calls.append(("xgroup_create", kwargs))
        if self.group_error is not None:
            raise self.group_error
        return True

    def xadd(
        self,
        stream: str,
        fields: dict[str, str],
        **kwargs: Any,
    ) -> str:
        self.calls.append(
            ("xadd", {"stream": stream, "fields": fields, **kwargs})
        )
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

    def xpending(self, stream: str, group: str) -> Any:
        self.calls.append(("xpending", {"stream": stream, "group": group}))
        if self.pending_error is not None:
            raise self.pending_error
        return self.pending_response

    def xinfo_groups(self, stream: str) -> Any:
        self.calls.append(("xinfo_groups", {"stream": stream}))
        return self.groups_response

    def xtrim(
        self,
        name: str,
        *,
        minid: str,
        approximate: bool,
    ) -> int:
        self.calls.append(
            (
                "xtrim",
                {
                    "name": name,
                    "minid": minid,
                    "approximate": approximate,
                },
            )
        )
        if self.trim_error is not None:
            raise self.trim_error
        return self.trim_result

    def xlen(self, stream: str) -> int:
        self.calls.append(("xlen", {"stream": stream}))
        return self.lengths.get(stream, 0)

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


def test_add_dlq_applies_approximate_maxlen_policy() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake, dlq_stream="forecast:dlq")

    client.add_dlq("payload", maxlen=250)

    _, kwargs = fake.calls[-1]
    assert kwargs == {
        "stream": "forecast:dlq",
        "fields": {"payload": "payload"},
        "maxlen": 250,
        "approximate": True,
    }


def test_add_without_maxlen_stays_unbounded() -> None:
    fake = FakeRedis()
    client = StreamsClient(fake)

    client.add("jobs", "payload")

    _, kwargs = fake.calls[-1]
    assert "maxlen" not in kwargs
    assert "approximate" not in kwargs


def _groups(last_delivered_id: str, name: str = "workers") -> list[Any]:
    return [
        {
            "name": name,
            "consumers": 1,
            "pending": 0,
            "last-delivered-id": last_delivered_id,
        }
    ]


def test_stream_length_and_group_inspection() -> None:
    fake = FakeRedis()
    fake.lengths["forecast:jobs"] = 7
    fake.groups_response = _groups("5-0")
    client = StreamsClient(fake)

    assert client.stream_length("forecast:jobs") == 7
    assert client.group_last_delivered_id("forecast:jobs", "workers") == "5-0"
    assert client.group_last_delivered_id("forecast:jobs", "other") is None

    fake.pending_response = {"pending": 3}
    assert client.pending_count("forecast:jobs", "workers") == 3
    fake.pending_response = ["2", "1-0", "2-0", None]
    assert client.pending_count("forecast:jobs", "workers") == 2
    fake.pending_response = []
    assert client.pending_count("forecast:jobs", "workers") is None


def _trimmer(
    fake: FakeRedis,
    *,
    enabled: bool = True,
    every: int = 1,
) -> StreamTrimmer:
    return StreamTrimmer(
        StreamsClient(fake),
        stream="forecast:jobs",
        group="workers",
        enabled=enabled,
        every=every,
    )


def test_trimmer_never_trims_while_entries_are_pending() -> None:
    fake = FakeRedis()
    fake.pending_response = [1, "123-5", "123-5", ["worker"]]
    fake.groups_response = _groups("123-5")

    _trimmer(fake).record_ack("123-5")

    names = [name for name, _ in fake.calls]
    assert "xinfo_groups" not in names
    assert "xtrim" not in names


def test_trimmer_keeps_entries_newer_than_the_acked_id() -> None:
    fake = FakeRedis()
    fake.groups_response = _groups("123-5")

    _trimmer(fake).record_ack("123-4")

    names = [name for name, _ in fake.calls]
    assert "xinfo_groups" in names
    assert "xtrim" not in names


def test_trimmer_uses_numeric_minid_after_newest_delivered_ack() -> None:
    fake = FakeRedis()
    fake.groups_response = _groups("123-5")

    _trimmer(fake).record_ack("123-5")

    _, kwargs = fake.calls[-1]
    assert kwargs == {
        "name": "forecast:jobs",
        "minid": "123-6",
        "approximate": False,
    }


def test_trimmer_compares_ids_numerically_not_lexicographically() -> None:
    fake = FakeRedis()
    fake.groups_response = _groups("9-0")

    _trimmer(fake).record_ack("10-0")

    _, kwargs = fake.calls[-1]
    assert kwargs["minid"] == "10-1"


def test_trimmer_swallows_errors_and_logs_no_stream_contents(
    caplog: pytest.LogCaptureFixture,
) -> None:
    fake = FakeRedis()
    fake.pending_error = Exception(
        "redis://:secret@redis:6379 payload={'job': 'private'}"
    )

    with caplog.at_level("WARNING"):
        _trimmer(fake).record_ack("123-5")

    assert "stream_trim_failed" in caplog.text
    assert "secret" not in caplog.text
    assert "payload" not in caplog.text
    assert "private" not in caplog.text


def test_trimmer_checks_only_every_configured_number_of_acks() -> None:
    fake = FakeRedis()
    fake.groups_response = _groups("123-5")
    trimmer = _trimmer(fake, every=3)

    trimmer.record_ack("123-5")
    trimmer.record_ack("123-5")

    names = [name for name, _ in fake.calls]
    assert "xpending" not in names

    trimmer.record_ack("123-5")

    assert [name for name, _ in fake.calls].count("xpending") == 1
    assert [name for name, _ in fake.calls].count("xtrim") == 1


def test_trimmer_does_nothing_when_disabled() -> None:
    fake = FakeRedis()

    _trimmer(fake, enabled=False).record_ack("123-5")

    assert fake.calls == []


def test_trimmer_does_not_trim_without_a_known_group() -> None:
    fake = FakeRedis()
    fake.groups_response = _groups("123-5", name="other")

    _trimmer(fake).record_ack("123-5")

    names = [name for name, _ in fake.calls]
    assert "xtrim" not in names


def test_trimmer_treats_unknown_pending_state_as_unsafe() -> None:
    fake = FakeRedis()
    fake.pending_response = ["invalid"]

    _trimmer(fake).record_ack("123-5")

    names = [name for name, _ in fake.calls]
    assert "xinfo_groups" not in names
    assert "xtrim" not in names


def _id_tuple(value: str) -> tuple[int, int]:
    milliseconds, sequence = value.split("-")
    return int(milliseconds), int(sequence)


class StatefulFakeRedis(FakeRedis):
    """Minimal stream model so trim safety can be asserted on real XLEN."""

    def __init__(self) -> None:
        super().__init__()
        self.entries: list[str] = []
        self.pending_ids: set[str] = set()
        self.last_delivered = "0-0"

    def deliver(self, entry_id: str) -> None:
        self.entries.append(entry_id)
        self.last_delivered = entry_id
        self.pending_ids.add(entry_id)

    def ack_entry(self, entry_id: str) -> None:
        self.pending_ids.discard(entry_id)

    def xpending(self, stream: str, group: str) -> Any:
        self.pending_response = {"pending": len(self.pending_ids)}
        return super().xpending(stream, group)

    def xinfo_groups(self, stream: str) -> Any:
        self.groups_response = [
            {
                "name": "workers",
                "last-delivered-id": self.last_delivered,
            }
        ]
        return super().xinfo_groups(stream)

    def xtrim(
        self,
        name: str,
        *,
        minid: str,
        approximate: bool,
    ) -> int:
        cutoff = _id_tuple(minid)
        before = len(self.entries)
        self.entries = [e for e in self.entries if _id_tuple(e) >= cutoff]
        super().xtrim(name, minid=minid, approximate=approximate)
        return before - len(self.entries)


def test_trimmer_keeps_jobs_stream_bounded_after_acks() -> None:
    fake = StatefulFakeRedis()
    trimmer = _trimmer(fake, every=2)
    max_length = 0

    for index in range(1, 21):
        entry = f"{index}-0"
        fake.deliver(entry)
        fake.ack_entry(entry)
        trimmer.record_ack(entry)
        max_length = max(max_length, len(fake.entries))

    assert max_length <= 2
    assert fake.entries == []


def test_trimmer_preserves_pending_and_newer_entries() -> None:
    fake = StatefulFakeRedis()
    trimmer = _trimmer(fake, every=1)

    for index in (1, 2, 3):
        fake.deliver(f"{index}-0")
    fake.ack_entry("1-0")
    fake.ack_entry("2-0")

    trimmer.record_ack("2-0")

    # 3-0 was delivered but is still pending: nothing may be trimmed.
    assert fake.entries == ["1-0", "2-0", "3-0"]

    fake.ack_entry("3-0")
    trimmer.record_ack("3-0")

    assert fake.entries == []
