"""Environment-backed settings for the SaaS worker.

The settings object is immutable and intentionally keeps ``REDIS_URL`` out of
its representation so it can never leak through logs or error messages.
"""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping

LOG_LEVELS = frozenset({"DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"})
DATA_MODES = frozenset({"live", "fixture"})
NEWS_MODES = frozenset({"live", "off"})


def _text(
    env: Mapping[str, str],
    name: str,
    default: str | None = None,
) -> str | None:
    raw = env.get(name)
    if raw is None:
        return default
    value = raw.strip()
    if not value:
        return default
    return value


def _choice(
    env: Mapping[str, str],
    name: str,
    default: str,
    allowed: frozenset[str],
) -> str:
    value = (_text(env, name, default) or default).lower()
    if value not in allowed:
        raise ValueError(f"{name} must be one of {sorted(allowed)}")
    return value


def _int(
    env: Mapping[str, str],
    name: str,
    default: int,
) -> int:
    raw = _text(env, name)
    if raw is None:
        return default
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be an integer") from None


def _float(
    env: Mapping[str, str],
    name: str,
    default: float,
) -> float:
    raw = _text(env, name)
    if raw is None:
        return default
    try:
        return float(raw)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be a number") from None


def _bool(
    env: Mapping[str, str],
    name: str,
    default: bool,
) -> bool:
    raw = _text(env, name)
    if raw is None:
        return default
    value = raw.strip().lower()
    if value in {"1", "true", "yes", "on"}:
        return True
    if value in {"0", "false", "no", "off"}:
        return False
    raise ValueError(f"{name} must be true or false")


@dataclass(frozen=True)
class Settings:
    """Validated worker configuration."""

    redis_url: str = field(repr=False)
    jobs_stream: str = "forecast:jobs"
    results_stream: str = "forecast:results"
    dlq_stream: str = "forecast:dlq"
    consumer_group: str = "forecast-workers"
    consumer_name: str = field(
        default_factory=lambda: f"worker-{socket.gethostname()}"
    )
    block_ms: int = 5000
    claim_idle_ms: int = 60000
    claim_interval_seconds: int = 30
    heartbeat_key: str = ""
    heartbeat_ttl_seconds: int = 30
    heartbeat_interval_seconds: int = 10
    data_mode: str = "live"
    fixture_csv: Path | None = None
    news_mode: str = "live"
    news_timeout_seconds: float = 12.0
    result_series_limit: int = 300
    max_result_bytes: int = 524288
    jobs_trim_enabled: bool = True
    jobs_trim_every: int = 100
    dlq_maxlen: int = 10000
    dlq_alert_at: int | None = None
    log_level: str = "INFO"
    llm_enabled: bool = False
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: str = field(default="", repr=False)
    llm_model: str = "gpt-4o-mini"
    llm_timeout_seconds: float = 60.0
    llm_max_tokens: int = 600

    def __post_init__(self) -> None:
        redis_url = str(self.redis_url or "").strip()
        if not redis_url:
            raise ValueError("REDIS_URL is required")
        object.__setattr__(self, "redis_url", redis_url)

        consumer_name = str(self.consumer_name or "").strip()
        if not consumer_name:
            consumer_name = f"worker-{socket.gethostname()}"
        object.__setattr__(self, "consumer_name", consumer_name)

        heartbeat_key = str(self.heartbeat_key or "").strip()
        if not heartbeat_key:
            heartbeat_key = f"forecast:worker:heartbeat:{consumer_name}"
        object.__setattr__(self, "heartbeat_key", heartbeat_key)

        data_mode = str(self.data_mode or "").strip().lower()
        if data_mode not in DATA_MODES:
            raise ValueError("FORECAST_DATA_MODE must be live or fixture")
        object.__setattr__(self, "data_mode", data_mode)

        news_mode = str(self.news_mode or "").strip().lower()
        if news_mode not in NEWS_MODES:
            raise ValueError("FORECAST_NEWS_MODE must be live or off")
        object.__setattr__(self, "news_mode", news_mode)

        fixture = self.fixture_csv
        if fixture is not None and not isinstance(fixture, Path):
            fixture = Path(str(fixture))
        if fixture is not None:
            fixture = fixture.expanduser().resolve()
        if data_mode == "fixture":
            if fixture is None:
                raise ValueError(
                    "FORECAST_FIXTURE_CSV is required when data mode is fixture"
                )
            if not fixture.is_file():
                raise ValueError("FORECAST_FIXTURE_CSV does not exist")
        object.__setattr__(self, "fixture_csv", fixture)

        if self.block_ms < 1:
            raise ValueError("FORECAST_BLOCK_MS must be at least 1")
        if self.claim_idle_ms < 0:
            raise ValueError("FORECAST_CLAIM_IDLE_MS must not be negative")
        if self.claim_interval_seconds < 1:
            raise ValueError(
                "FORECAST_CLAIM_INTERVAL_SECONDS must be at least 1"
            )
        if self.heartbeat_ttl_seconds < 1:
            raise ValueError(
                "FORECAST_HEARTBEAT_TTL_SECONDS must be at least 1"
            )
        if self.heartbeat_interval_seconds < 1:
            raise ValueError(
                "FORECAST_HEARTBEAT_INTERVAL_SECONDS must be at least 1"
            )
        if self.news_timeout_seconds <= 0:
            raise ValueError(
                "FORECAST_NEWS_TIMEOUT_SECONDS must be greater than zero"
            )
        if not 1 <= self.result_series_limit <= 300:
            raise ValueError(
                "FORECAST_RESULT_SERIES_LIMIT must be between 1 and 300"
            )
        if self.max_result_bytes <= 0:
            raise ValueError(
                "FORECAST_MAX_RESULT_BYTES must be greater than zero"
            )
        if not 1 <= self.jobs_trim_every <= 10000:
            raise ValueError(
                "FORECAST_JOBS_TRIM_EVERY must be between 1 and 10000"
            )
        if not 1 <= self.dlq_maxlen <= 10_000_000:
            raise ValueError(
                "FORECAST_DLQ_MAXLEN must be between 1 and 10000000"
            )
        alert_at = self.dlq_alert_at
        if alert_at is None:
            # Default tracks the configured cap so changing only MAXLEN never
            # produces a threshold above it.
            alert_at = max(1, self.dlq_maxlen * 4 // 5)
        if not 1 <= alert_at <= self.dlq_maxlen:
            raise ValueError(
                "FORECAST_DLQ_ALERT_AT must be between 1 and FORECAST_DLQ_MAXLEN"
            )
        object.__setattr__(self, "dlq_alert_at", alert_at)

        llm_base_url = str(self.llm_base_url or "").strip().rstrip("/") or "https://api.openai.com/v1"
        object.__setattr__(self, "llm_base_url", llm_base_url)
        llm_model = str(self.llm_model or "").strip() or "gpt-4o-mini"
        object.__setattr__(self, "llm_model", llm_model)
        if self.llm_timeout_seconds <= 0:
            raise ValueError("LLM_TIMEOUT_SECONDS must be greater than zero")
        if not 1 <= self.llm_max_tokens <= 4000:
            raise ValueError("LLM_MAX_TOKENS must be between 1 and 4000")

        log_level = str(self.log_level or "INFO").strip().upper()
        if log_level not in LOG_LEVELS:
            raise ValueError("FORECAST_LOG_LEVEL is invalid")
        object.__setattr__(self, "log_level", log_level)

    @classmethod
    def from_env(
        cls,
        env: Mapping[str, str] | None = None,
    ) -> "Settings":
        """Build settings from an explicit mapping or the process environment."""

        source: Mapping[str, str] = os.environ if env is None else env

        consumer_name = _text(source, "FORECAST_CONSUMER_NAME")
        if consumer_name is None:
            consumer_name = f"worker-{socket.gethostname()}"

        heartbeat_key = _text(source, "FORECAST_HEARTBEAT_KEY")
        if heartbeat_key is None:
            heartbeat_key = f"forecast:worker:heartbeat:{consumer_name}"

        fixture_raw = _text(source, "FORECAST_FIXTURE_CSV")
        fixture_csv = Path(fixture_raw) if fixture_raw is not None else None

        dlq_maxlen = _int(source, "FORECAST_DLQ_MAXLEN", 10000)
        dlq_alert_at = (
            _int(source, "FORECAST_DLQ_ALERT_AT", 0)
            if _text(source, "FORECAST_DLQ_ALERT_AT") is not None
            else None
        )

        return cls(
            redis_url=_text(source, "REDIS_URL") or "",
            jobs_stream=_text(source, "FORECAST_JOBS_STREAM", "forecast:jobs")
            or "forecast:jobs",
            results_stream=_text(
                source, "FORECAST_RESULTS_STREAM", "forecast:results"
            )
            or "forecast:results",
            dlq_stream=_text(source, "FORECAST_DLQ_STREAM", "forecast:dlq")
            or "forecast:dlq",
            consumer_group=_text(
                source, "FORECAST_CONSUMER_GROUP", "forecast-workers"
            )
            or "forecast-workers",
            consumer_name=consumer_name,
            block_ms=_int(source, "FORECAST_BLOCK_MS", 5000),
            claim_idle_ms=_int(source, "FORECAST_CLAIM_IDLE_MS", 60000),
            claim_interval_seconds=_int(
                source, "FORECAST_CLAIM_INTERVAL_SECONDS", 30
            ),
            heartbeat_key=heartbeat_key,
            heartbeat_ttl_seconds=_int(
                source, "FORECAST_HEARTBEAT_TTL_SECONDS", 30
            ),
            heartbeat_interval_seconds=_int(
                source, "FORECAST_HEARTBEAT_INTERVAL_SECONDS", 10
            ),
            data_mode=_choice(
                source, "FORECAST_DATA_MODE", "live", DATA_MODES
            ),
            fixture_csv=fixture_csv,
            news_mode=_choice(source, "FORECAST_NEWS_MODE", "live", NEWS_MODES),
            news_timeout_seconds=_float(
                source, "FORECAST_NEWS_TIMEOUT_SECONDS", 12.0
            ),
            result_series_limit=_int(
                source, "FORECAST_RESULT_SERIES_LIMIT", 300
            ),
            max_result_bytes=_int(
                source, "FORECAST_MAX_RESULT_BYTES", 524288
            ),
            jobs_trim_enabled=_bool(
                source, "FORECAST_JOBS_TRIM_ENABLED", True
            ),
            jobs_trim_every=_int(source, "FORECAST_JOBS_TRIM_EVERY", 100),
            dlq_maxlen=dlq_maxlen,
            dlq_alert_at=dlq_alert_at,
            log_level=(
                _text(source, "FORECAST_LOG_LEVEL", "INFO") or "INFO"
            ).upper(),
            llm_enabled=str(source.get("LLM_ENABLED", "")).strip().lower()
            in {"1", "true", "yes", "on"},
            llm_base_url=_text(source, "LLM_BASE_URL", "https://api.openai.com/v1")
            or "https://api.openai.com/v1",
            llm_api_key=_text(source, "LLM_API_KEY", "") or "",
            llm_model=_text(source, "LLM_MODEL", "gpt-4o-mini") or "gpt-4o-mini",
            llm_timeout_seconds=_float(source, "LLM_TIMEOUT_SECONDS", 60.0),
            llm_max_tokens=_int(source, "LLM_MAX_TOKENS", 600),
        )

    def llm_config(self):
        """Expose worker LLM settings as a core LlmConfig (key kept in memory)."""
        from signalo.core.llm.config import LlmConfig

        return LlmConfig(
            enabled=bool(self.llm_enabled),
            base_url=str(self.llm_base_url or "https://api.openai.com/v1"),
            api_key=str(self.llm_api_key or ""),
            model=str(self.llm_model or "gpt-4o-mini"),
            timeout_seconds=float(self.llm_timeout_seconds),
            max_tokens=int(self.llm_max_tokens),
        )
