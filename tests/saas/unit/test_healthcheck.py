"""Unit tests for the worker healthcheck."""

from __future__ import annotations

import json

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError

from signalo.saas.healthcheck import check_health, main
from signalo.saas.settings import Settings

SECRET_URL = "redis://user:supersecret@localhost:6379/4"


class FakeStreams:
    def __init__(self, heartbeat: str | None = "2026-11-12T12:00:00Z") -> None:
        self.heartbeat = heartbeat
        self.ping_error: Exception | None = None
        self.get_error: Exception | None = None
        self.closed = False

    def ping(self) -> bool:
        if self.ping_error is not None:
            raise self.ping_error
        return True

    def get(self, key: str) -> str | None:
        if self.get_error is not None:
            raise self.get_error
        return self.heartbeat

    def close(self) -> None:
        self.closed = True


def _settings() -> Settings:
    return Settings(redis_url=SECRET_URL)


def test_heartbeat_present_is_healthy() -> None:
    code, body = check_health(_settings(), streams=FakeStreams())

    assert code == 0
    assert body == {"status": "ok"}


def test_missing_heartbeat_is_unhealthy() -> None:
    code, body = check_health(_settings(), streams=FakeStreams(None))

    assert code == 1
    assert body["status"] == "unhealthy"
    assert body["reason"] == "heartbeat missing"


def test_redis_error_is_unhealthy_and_safe() -> None:
    fake = FakeStreams()
    fake.ping_error = RedisConnectionError(
        "Error connecting to redis://user:supersecret@localhost:6379/4"
    )

    code, body = check_health(_settings(), streams=fake)

    assert code == 1
    assert body["status"] == "unhealthy"
    assert body["reason"].startswith("redis_error:")
    serialized = json.dumps(body)
    assert "supersecret" not in serialized
    assert "redis://" not in serialized


def test_get_error_is_unhealthy() -> None:
    fake = FakeStreams()
    fake.get_error = RedisConnectionError("down")

    code, body = check_health(_settings(), streams=fake)

    assert code == 1
    assert body["status"] == "unhealthy"


def test_main_reports_ok_with_injected_client(capsys: pytest.CaptureFixture[str]) -> None:
    env = {"REDIS_URL": SECRET_URL}

    code = main(env, streams=FakeStreams())

    captured = capsys.readouterr()
    payload = json.loads(captured.out)
    assert code == 0
    assert payload == {"status": "ok"}
    assert "supersecret" not in captured.out
    assert "redis://" not in captured.out


def test_main_invalid_env_exits_two_without_secret(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code = main({})

    captured = capsys.readouterr()
    payload = json.loads(captured.out)
    assert code == 2
    assert payload == {"status": "error", "reason": "invalid configuration"}
    assert "REDIS_URL" not in captured.out
