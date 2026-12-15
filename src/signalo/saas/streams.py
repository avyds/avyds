"""Thin, testable wrapper around Redis Streams operations."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import redis
from redis.exceptions import ResponseError

DEFAULT_DLQ_STREAM = "forecast:dlq"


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

    def add(self, stream: str, payload: str) -> str:
        message_id = self.client.xadd(stream, {"payload": payload})
        return _decode(message_id)

    def add_dlq(self, payload: str) -> str:
        return self.add(self.dlq_stream, payload)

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
