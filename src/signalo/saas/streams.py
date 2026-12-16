"""Thin, testable wrapper around Redis Streams operations."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import redis
from redis.exceptions import ResponseError

DEFAULT_DLQ_STREAM = "forecast:dlq"
MAX_STREAM_SEQUENCE = 2**64 - 1


@dataclass(frozen=True)
class StreamMessage:
    """A normalized stream entry."""

    id: str
    payload: str | None
    fields: dict[str, str]


def _decode(value: Any) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value)


def _normalize_fields(raw: Any) -> dict[str, str]:
    if raw is None:
        return {}
    if isinstance(raw, dict):
        items = raw.items()
    elif isinstance(raw, (list, tuple)):
        if len(raw) % 2 != 0:
            return {}
        items = zip(raw[::2], raw[1::2])
    else:
        return {}
    return {_decode(key): _decode(value) for key, value in items}


def _message_from_entry(entry: Any) -> StreamMessage | None:
    if not isinstance(entry, (list, tuple)) or len(entry) < 2:
        return None
    message_id = entry[0]
    if message_id is None:
        return None
    fields = _normalize_fields(entry[1])
    return StreamMessage(
        id=_decode(message_id),
        payload=fields.get("payload"),
        fields=fields,
    )


def _normalize_entries(entries: Any) -> list[StreamMessage]:
    if not entries:
        return []
    messages: list[StreamMessage] = []
    for entry in entries:
        message = _message_from_entry(entry)
        if message is not None:
            messages.append(message)
    return messages


def _normalize_read_response(response: Any) -> list[StreamMessage]:
    if not response:
        return []
    if isinstance(response, dict):
        entries: list[Any] = []
        for value in response.values():
            if value:
                entries.extend(value)
        return _normalize_entries(entries)
    if isinstance(response, (list, tuple)):
        # redis-py returns either ``{stream: entries}`` or a list of
        # ``[stream, entries]`` pairs depending on version/decoding mode.
        is_stream_list = bool(response) and all(
            isinstance(item, (list, tuple))
            and len(item) == 2
            and isinstance(item[1], (list, tuple))
            and (
                not item[1]
                or isinstance(item[1][0], (list, tuple))
            )
            for item in response
        )
        if is_stream_list:
            entries = []
            for _stream, stream_entries in response:
                if stream_entries:
                    entries.extend(stream_entries)
            return _normalize_entries(entries)
    return _normalize_entries(response)


def _normalize_claim_response(response: Any) -> list[StreamMessage]:
    """Support the different XAUTOCLAIM shapes returned by redis-py."""

    if not response:
        return []
    if isinstance(response, dict):
        entries = response.get("messages") or response.get("entries") or []
        return _normalize_entries(entries)
    if isinstance(response, (list, tuple)):
        if (
            len(response) >= 2
            and isinstance(response[1], (list, tuple))
            and (
                not response[1]
                or not isinstance(response[1][0], (str, bytes))
            )
        ):
            return _normalize_entries(response[1])
        return _normalize_entries(response)
    return []


def _parse_stream_id(value: Any) -> tuple[int, int] | None:
    """Parse a Redis stream ID into numeric (milliseconds, sequence) parts."""
    if value is None:
        return None
    parts = _decode(value).split("-")
    if len(parts) != 2 or not all(part.isdigit() for part in parts):
        return None
    milliseconds, sequence = int(parts[0]), int(parts[1])
    if sequence > MAX_STREAM_SEQUENCE:
        return None
    return milliseconds, sequence


def _compare_stream_ids(left: Any, right: Any) -> int | None:
    """Return -1/0/1 for valid stream IDs and None when either is malformed.

    Numeric comparison is required because ``10-0`` sorts before ``9-0`` as
    text.
    """
    first = _parse_stream_id(left)
    second = _parse_stream_id(right)
    if first is None or second is None:
        return None
    if first == second:
        return 0
    return -1 if first < second else 1


def _next_stream_id(value: Any) -> str | None:
    """Smallest ID strictly greater than ``value``; used as XTRIM MINID."""
    parsed = _parse_stream_id(value)
    if parsed is None:
        return None
    milliseconds, sequence = parsed
    if sequence < MAX_STREAM_SEQUENCE:
        return f"{milliseconds}-{sequence + 1}"
    return f"{milliseconds + 1}-0"


def _pending_count(response: Any) -> int | None:
    """Read the pending count from either redis-py XPENDING response shape."""
    if isinstance(response, dict):
        raw = response.get("pending")
    elif isinstance(response, (list, tuple)) and response:
        raw = response[0]
    else:
        return None
    try:
        count = int(raw)
    except (TypeError, ValueError):
        return None
    return count if count >= 0 else None


def _group_last_delivered_id(groups: Any, group_name: str) -> str | None:
    """Find ``last-delivered-id`` for one group in an XINFO GROUPS response."""
    if not groups:
        return None
    for group in groups:
        if isinstance(group, dict):
            name = group.get("name")
            last_delivered = group.get("last-delivered-id")
        elif isinstance(group, (list, tuple)):
            fields = _normalize_fields(group)
            name = fields.get("name")
            last_delivered = fields.get("last-delivered-id")
        else:
            continue
        if (
            name is not None
            and _decode(name) == group_name
            and last_delivered is not None
        ):
            return _decode(last_delivered)
    return None


class StreamsClient:
    """Redis Streams client used by the worker, healthcheck, and tests."""

    def __init__(
        self,
        client: Any,
        *,
        dlq_stream: str = DEFAULT_DLQ_STREAM,
    ) -> None:
        self.client = client
        self.dlq_stream = dlq_stream

    @classmethod
    def from_url(
        cls,
        url: str,
        *,
        dlq_stream: str = DEFAULT_DLQ_STREAM,
        socket_timeout: float | None = None,
    ) -> "StreamsClient":
        client = redis.Redis.from_url(
            url,
            decode_responses=True,
            socket_timeout=socket_timeout,
        )
        return cls(client, dlq_stream=dlq_stream)

    def ensure_group(self, stream: str, group: str) -> None:
        try:
            self.client.xgroup_create(
                name=stream,
                groupname=group,
                id="0",
                mkstream=True,
            )
        except ResponseError as exc:
            if "BUSYGROUP" not in str(exc):
                raise

    def add(
        self,
        stream: str,
        payload: str,
        *,
        maxlen: int | None = None,
    ) -> str:
        kwargs: dict[str, Any] = {}
        if maxlen is not None:
            # Approximate trimming keeps XADD cheap; Redis may retain a few
            # entries beyond the cap (one macro node), never unbounded growth.
            kwargs = {"maxlen": int(maxlen), "approximate": True}
        message_id = self.client.xadd(stream, {"payload": payload}, **kwargs)
        return _decode(message_id)

    def add_dlq(self, payload: str, *, maxlen: int | None = None) -> str:
        return self.add(self.dlq_stream, payload, maxlen=maxlen)

    def read_group(
        self,
        stream: str,
        group: str,
        consumer: str,
        count: int = 1,
        block_ms: int | None = 5000,
    ) -> list[StreamMessage]:
        kwargs: dict[str, Any] = {
            "groupname": group,
            "consumername": consumer,
            "streams": {stream: ">"},
            "count": count,
        }
        if block_ms is not None:
            kwargs["block"] = block_ms
        response = self.client.xreadgroup(**kwargs)
        return _normalize_read_response(response)

    def claim(
        self,
        stream: str,
        group: str,
        consumer: str,
        min_idle_ms: int,
        count: int = 10,
        start_id: str = "0-0",
    ) -> list[StreamMessage]:
        response = self.client.xautoclaim(
            name=stream,
            groupname=group,
            consumername=consumer,
            min_idle_time=min_idle_ms,
            start_id=start_id,
            count=count,
        )
        return _normalize_claim_response(response)

    def ack(self, stream: str, group: str, message_id: str) -> int:
        return int(self.client.xack(stream, group, message_id))

    def pending_count(self, stream: str, group: str) -> int | None:
        return _pending_count(self.client.xpending(stream, group))

    def group_last_delivered_id(self, stream: str, group: str) -> str | None:
        return _group_last_delivered_id(
            self.client.xinfo_groups(stream),
            group,
        )

    def trim_before(self, stream: str, min_id: str) -> int:
        return int(
            self.client.xtrim(name=stream, minid=min_id, approximate=False)
        )

    def stream_length(self, stream: str) -> int:
        return int(self.client.xlen(stream))

    def heartbeat(self, key: str, ttl_seconds: int) -> None:
        timestamp = (
            datetime.now(timezone.utc)
            .isoformat(timespec="seconds")
            .replace("+00:00", "Z")
        )
        self.client.set(key, timestamp, ex=ttl_seconds)

    def get(self, key: str) -> str | None:
        value = self.client.get(key)
        if value is None:
            return None
        return _decode(value)

    def ping(self) -> bool:
        return bool(self.client.ping())

    def close(self) -> None:
        close = getattr(self.client, "close", None)
        if callable(close):
            try:
                close()
            except Exception:
                # Closing is best-effort; shutdown must stay clean.
                pass


class StreamTrimmer:
    """Pending-safe stream trimming after ACKs.

    Mirrors the API-side ``ResultsStreamTrimmer``: entries are removed only
    when the consumer group has no pending entries and the ACKed ID covers the
    newest entry delivered to the group. Any inspection or trim error is
    swallowed so an ACK is never turned into a processing failure.
    """

    def __init__(
        self,
        streams: StreamsClient,
        *,
        stream: str,
        group: str,
        enabled: bool = True,
        every: int = 100,
        logger: logging.Logger | None = None,
    ) -> None:
        self.streams = streams
        self.stream = stream
        self.group = group
        self.enabled = bool(enabled)
        self.every = max(1, int(every))
        self.logger = logger or logging.getLogger(__name__)
        self._acked_since_last_check = 0

    def record_ack(self, acked_id: str) -> None:
        if not self.enabled:
            return
        self._acked_since_last_check += 1
        if self._acked_since_last_check < self.every:
            return
        self._acked_since_last_check = 0
        try:
            self._trim_if_safe(acked_id)
        except Exception:
            # Never leak stream contents or credentials through an ACK path.
            self.logger.warning(
                "stream_trim_failed",
                extra={"errorCode": "STREAM_TRIM_FAILED"},
            )

    def _trim_if_safe(self, acked_id: str) -> None:
        pending = self.streams.pending_count(self.stream, self.group)
        # Unknown pending state is treated as unsafe.
        if pending is None or pending > 0:
            return

        last_delivered = self.streams.group_last_delivered_id(
            self.stream,
            self.group,
        )
        if last_delivered is None:
            return

        comparison = _compare_stream_ids(acked_id, last_delivered)
        # Only trim when this ACK covers the newest delivered entry. An older
        # ACK can hide a newer entry that another consumer has not ACKed yet.
        if comparison is None or comparison < 0:
            return

        trim_before = _next_stream_id(acked_id)
        if trim_before is None:
            return

        self.streams.trim_before(self.stream, trim_before)
