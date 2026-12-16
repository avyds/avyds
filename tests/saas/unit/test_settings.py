"""Unit tests for worker settings validation."""

from __future__ import annotations

from pathlib import Path

import pytest

from signalo.paths import SAMPLE_CRYPTO_CSV
from signalo.saas.settings import Settings

REDIS_URL = "redis://user:supersecret@localhost:6379/3"


def _env(**overrides: str) -> dict[str, str]:
    values = {"REDIS_URL": REDIS_URL}
    values.update(overrides)
    return values


def test_redis_url_is_required() -> None:
    with pytest.raises(ValueError, match="REDIS_URL"):
        Settings.from_env({})
    with pytest.raises(ValueError, match="REDIS_URL"):
        Settings.from_env({"REDIS_URL": "   "})


def test_defaults_are_applied() -> None:
    settings = Settings.from_env(_env())

    assert settings.redis_url == REDIS_URL
    assert settings.jobs_stream == "forecast:jobs"
    assert settings.results_stream == "forecast:results"
    assert settings.dlq_stream == "forecast:dlq"
    assert settings.consumer_group == "forecast-workers"
    assert settings.consumer_name.startswith("worker-")
    assert settings.heartbeat_key == (
        f"forecast:worker:heartbeat:{settings.consumer_name}"
    )
    assert settings.block_ms == 5000
    assert settings.claim_idle_ms == 60000
    assert settings.claim_interval_seconds == 30
    assert settings.heartbeat_ttl_seconds == 30
    assert settings.heartbeat_interval_seconds == 10
    assert settings.data_mode == "live"
    assert settings.fixture_csv is None
    assert settings.news_mode == "live"
    assert settings.news_timeout_seconds == 12.0
    assert settings.result_series_limit == 300
    assert settings.max_result_bytes == 524288
    assert settings.jobs_trim_enabled is True
    assert settings.jobs_trim_every == 100
    assert settings.dlq_maxlen == 10000
    assert settings.dlq_alert_at == 8000
    assert settings.log_level == "INFO"


def test_fixture_mode_requires_an_existing_fixture() -> None:
    with pytest.raises(ValueError, match="FORECAST_FIXTURE_CSV"):
        Settings.from_env(_env(FORECAST_DATA_MODE="fixture"))

    with pytest.raises(ValueError, match="FORECAST_FIXTURE_CSV"):
        Settings.from_env(
            _env(
                FORECAST_DATA_MODE="fixture",
                FORECAST_FIXTURE_CSV=str(SAMPLE_CRYPTO_CSV.with_name("nope.csv")),
            )
        )

    settings = Settings.from_env(
        _env(
            FORECAST_DATA_MODE="fixture",
            FORECAST_FIXTURE_CSV=str(SAMPLE_CRYPTO_CSV),
        )
    )
    assert settings.fixture_csv == Path(SAMPLE_CRYPTO_CSV).resolve()


def test_fixture_path_is_ignored_in_live_mode() -> None:
    settings = Settings.from_env(
        _env(FORECAST_FIXTURE_CSV=str(SAMPLE_CRYPTO_CSV))
    )
    assert settings.data_mode == "live"
    assert settings.fixture_csv == Path(SAMPLE_CRYPTO_CSV).resolve()


def test_missing_fixture_path_is_tolerated_in_live_mode() -> None:
    settings = Settings.from_env(
        _env(FORECAST_FIXTURE_CSV="/does/not/exist.csv")
    )
    assert settings.data_mode == "live"
    assert str(settings.fixture_csv).endswith("exist.csv")


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("FORECAST_DATA_MODE", "cloud"),
        ("FORECAST_NEWS_MODE", "sometimes"),
        ("FORECAST_LOG_LEVEL", "verbose"),
    ],
)
def test_invalid_modes_are_rejected(name: str, value: str) -> None:
    with pytest.raises(ValueError, match=name):
        Settings.from_env(_env(**{name: value}))


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("FORECAST_BLOCK_MS", "zero"),
        ("FORECAST_BLOCK_MS", "0"),
        ("FORECAST_CLAIM_IDLE_MS", "-1"),
        ("FORECAST_CLAIM_INTERVAL_SECONDS", "0"),
        ("FORECAST_HEARTBEAT_TTL_SECONDS", "0"),
        ("FORECAST_HEARTBEAT_INTERVAL_SECONDS", "0"),
        ("FORECAST_NEWS_TIMEOUT_SECONDS", "zero"),
        ("FORECAST_NEWS_TIMEOUT_SECONDS", "0"),
        ("FORECAST_RESULT_SERIES_LIMIT", "0"),
        ("FORECAST_RESULT_SERIES_LIMIT", "301"),
        ("FORECAST_MAX_RESULT_BYTES", "0"),
        ("FORECAST_MAX_RESULT_BYTES", "lots"),
        ("FORECAST_JOBS_TRIM_ENABLED", "sometimes"),
        ("FORECAST_JOBS_TRIM_EVERY", "0"),
        ("FORECAST_JOBS_TRIM_EVERY", "10001"),
        ("FORECAST_DLQ_MAXLEN", "0"),
        ("FORECAST_DLQ_ALERT_AT", "0"),
    ],
)
def test_invalid_numbers_are_rejected(name: str, value: str) -> None:
    with pytest.raises(ValueError, match=name):
        Settings.from_env(_env(**{name: value}))


def test_dlq_alert_default_follows_configured_maxlen() -> None:
    settings = Settings.from_env(_env(FORECAST_DLQ_MAXLEN="1000"))

    assert settings.dlq_maxlen == 1000
    assert settings.dlq_alert_at == 800


def test_dlq_alert_must_not_exceed_maxlen() -> None:
    with pytest.raises(ValueError, match="FORECAST_DLQ_ALERT_AT"):
        Settings.from_env(
            _env(FORECAST_DLQ_MAXLEN="100", FORECAST_DLQ_ALERT_AT="101")
        )


def test_jobs_trim_and_dlq_policy_accept_explicit_values() -> None:
    settings = Settings.from_env(
        _env(
            FORECAST_JOBS_TRIM_ENABLED="false",
            FORECAST_JOBS_TRIM_EVERY="7",
            FORECAST_DLQ_MAXLEN="500",
            FORECAST_DLQ_ALERT_AT="450",
        )
    )

    assert settings.jobs_trim_enabled is False
    assert settings.jobs_trim_every == 7
    assert settings.dlq_maxlen == 500
    assert settings.dlq_alert_at == 450


def test_repr_and_str_never_expose_redis_url() -> None:
    settings = Settings.from_env(_env())

    rendered = f"{settings!r} {settings}"
    assert REDIS_URL not in rendered
    assert "supersecret" not in rendered
    assert "redis://" not in rendered


def test_env_mapping_is_injected_instead_of_process_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("REDIS_URL", "redis://process-env:6379/0")
    monkeypatch.setenv("FORECAST_CONSUMER_NAME", "process-worker")

    settings = Settings.from_env(
        _env(
            REDIS_URL="redis://injected:6379/9",
            FORECAST_CONSUMER_NAME="injected-worker",
        )
    )

    assert settings.redis_url == "redis://injected:6379/9"
    assert settings.consumer_name == "injected-worker"
    assert settings.heartbeat_key == (
        "forecast:worker:heartbeat:injected-worker"
    )


def test_custom_consumer_name_and_heartbeat_key() -> None:
    settings = Settings.from_env(
        _env(
            FORECAST_CONSUMER_NAME="worker-a",
            FORECAST_HEARTBEAT_KEY="custom:heartbeat",
            FORECAST_FIXTURE_CSV="",
        )
    )
    assert settings.consumer_name == "worker-a"
    assert settings.heartbeat_key == "custom:heartbeat"
