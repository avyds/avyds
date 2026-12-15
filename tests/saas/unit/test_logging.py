"""Unit tests for the JSON log formatter and handler setup."""

from __future__ import annotations

import io
import json
import logging
from datetime import datetime

from signalo.saas.logging import JsonFormatter, configure_logging


def _record(message: str = "hello") -> logging.LogRecord:
    return logging.LogRecord(
        name="signalo.test",
        level=logging.INFO,
        pathname=__file__,
        lineno=10,
        msg=message,
        args=(),
        exc_info=None,
    )


def test_formatter_emits_valid_json_with_event_and_extra_fields() -> None:
    record = _record("job finished")
    record.event = "job_completed"
    record.jobId = "job-123"
    record.attempt = 0
    record.durationMs = 42
    record.errorCode = "NONE"
    record.errorType = "MarketDataUnavailable"
    record.stream = "forecast:results"
    record.messageId = "1730000000000-0"

    payload = json.loads(JsonFormatter().format(record))

    assert payload["level"] == "INFO"
    assert payload["logger"] == "signalo.test"
    assert payload["event"] == "job_completed"
    assert payload["message"] == "job finished"
    assert payload["jobId"] == "job-123"
    assert payload["attempt"] == 0
    assert payload["durationMs"] == 42
    assert payload["errorCode"] == "NONE"
    assert payload["errorType"] == "MarketDataUnavailable"
    assert payload["stream"] == "forecast:results"
    assert payload["messageId"] == "1730000000000-0"

    parsed = datetime.fromisoformat(payload["timestamp"].replace("Z", "+00:00"))
    assert parsed.tzinfo is not None
    assert payload["timestamp"].endswith("Z")


def test_unknown_or_sensitive_extra_fields_are_dropped() -> None:
    record = _record("safe message")
    record.event = "job_completed"
    record.payload = {"request": "secret body"}
    record.redis_url = "redis://user:secret@localhost:6379/0"
    record.request_body = {"password": "secret"}

    payload = json.loads(JsonFormatter().format(record))

    assert "payload" not in payload
    assert "redis_url" not in payload
    assert "request_body" not in payload
    serialized = json.dumps(payload)
    assert "secret body" not in serialized
    assert "supersecret" not in serialized


def test_message_urls_and_credentials_are_redacted() -> None:
    formatter = JsonFormatter()
    record = _record(
        "connecting to redis://user:supersecret@redis:6379/0 "
        "with token=abc123"
    )

    payload = json.loads(formatter.format(record))

    assert "redis://" not in payload["message"]
    assert "supersecret" not in payload["message"]
    assert "abc123" not in payload["message"]
    assert "[redacted-url]" in payload["message"]


def test_configure_logging_does_not_duplicate_handlers() -> None:
    stream = io.StringIO()
    configure_logging("INFO", stream=stream)
    configure_logging("INFO", stream=stream)

    root = logging.getLogger()
    owned = [
        handler
        for handler in root.handlers
        if getattr(handler, "_signalo_json_handler", False)
    ]
    assert len(owned) == 1

    logger = logging.getLogger("signalo.test.handler")
    logger.info("event line", extra={"event": "test_event", "jobId": "j1"})

    lines = [line for line in stream.getvalue().splitlines() if line]
    assert len(lines) == 1
    payload = json.loads(lines[0])
    assert payload["event"] == "test_event"
    assert payload["jobId"] == "j1"
