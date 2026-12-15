"""Structured JSON logging for the SaaS worker.

Only an explicit allow-list of extra fields reaches stdout. Messages are
scrubbed of URLs and common credential assignments so payloads, connection
strings, and secrets never end up in logs.
"""

from __future__ import annotations

import json
import logging
import re
import sys
from datetime import datetime, timezone
from typing import Any, TextIO

_SAFE_EXTRA_FIELDS = frozenset(
    {
        "jobId",
        "attempt",
        "durationMs",
        "errorCode",
        "errorType",
        "stream",
        "messageId",
        "consumer",
        "group",
        "status",
        "event",
    }
)

_URL_PATTERN = re.compile(
    r"\b(?:redis|rediss|postgres|postgresql|mysql|mongodb|amqp|https?)"
    r"://[^\s\"'<>]+",
    re.IGNORECASE,
)
_CREDENTIAL_PATTERN = re.compile(
    r"(?i)\b(password|passwd|secret|token|api[_-]?key)=([^\s,;]+)"
)


def redact_text(value: str) -> str:
    """Remove connection strings and credential assignments from text."""

    redacted = _URL_PATTERN.sub("[redacted-url]", value)
    return _CREDENTIAL_PATTERN.sub(r"\1=[redacted]", redacted)


class JsonFormatter(logging.Formatter):
    """Render a log record as one compact JSON object."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(
                record.created, tz=timezone.utc
            )
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "event": getattr(record, "event", record.levelname.lower()),
            "message": redact_text(record.getMessage()),
        }

        for name in _SAFE_EXTRA_FIELDS:
            if name == "event":
                continue
            if hasattr(record, name):
                value = getattr(record, name)
                if value is not None:
                    payload[name] = value

        if record.exc_info and record.exc_info[0] is not None:
            payload["errorType"] = record.exc_info[0].__name__

        return json.dumps(
            payload,
            ensure_ascii=False,
            separators=(",", ":"),
            default=str,
        )


def _level_number(level: str | int) -> int:
    if isinstance(level, int):
        return level
    resolved = logging.getLevelName(str(level).strip().upper())
    return resolved if isinstance(resolved, int) else logging.INFO


def configure_logging(
    level: str | int = "INFO",
    *,
    stream: TextIO | None = None,
) -> logging.Handler:
    """Attach exactly one JSON handler to the root logger.

    Repeated calls do not stack handlers. When a new stream is supplied the
    previous Signalо-owned handler is replaced; unrelated handlers are left
    untouched.
    """

    root = logging.getLogger()
    for handler in list(root.handlers):
        if getattr(handler, "_signalo_json_handler", False):
            root.removeHandler(handler)
            handler.close()

    target = stream if stream is not None else sys.stdout
    handler = logging.StreamHandler(target)
    handler.setFormatter(JsonFormatter())
    handler._signalo_json_handler = True  # type: ignore[attr-defined]
    root.addHandler(handler)
    root.setLevel(_level_number(level))
    return handler
