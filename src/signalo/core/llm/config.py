"""Environment-backed configuration for the advisory LLM.

Secrets are never included in reprs or payloads. The module reads the shared
``LLM_*`` variables used by both the legacy CLI and the SaaS worker:

    LLM_ENABLED / LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
    LLM_TIMEOUT_SECONDS / LLM_MAX_TOKENS
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Mapping


def _text(env: Mapping[str, str], name: str, default: str | None = None) -> str | None:
    raw = env.get(name)
    if raw is None:
        return default
    value = raw.strip()
    if not value:
        return default
    return value


def _bool(env: Mapping[str, str], name: str, default: bool = False) -> bool:
    raw = env.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _float(env: Mapping[str, str], name: str, default: float) -> float:
    raw = env.get(name)
    if raw is None:
        return default
    try:
        return float(raw)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be a number") from None


def _int(env: Mapping[str, str], name: str, default: int) -> int:
    raw = env.get(name)
    if raw is None:
        return default
    try:
        return int(raw)
    except (TypeError, ValueError):
        raise ValueError(f"{name} must be an integer") from None


@dataclass(frozen=True)
class LlmConfig:
    """Validated LLM configuration (API key kept out of repr)."""

    enabled: bool = False
    base_url: str = "https://api.openai.com/v1"
    api_key: str = field(default="", repr=False)
    model: str = "gpt-4o-mini"
    timeout_seconds: float = 60.0
    max_tokens: int = 600

    PROMPT_VERSION = "llm-prompt-v1"

    def is_configured(self) -> bool:
        return bool(
            self.enabled
            and self.api_key.strip()
            and self.base_url.strip()
            and self.model.strip()
        )

    def sanitized_model(self) -> str:
        return self.model.strip()[:64] or "unknown"

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "LlmConfig":
        source: Mapping[str, str] = os.environ if env is None else env
        base_url = _text(source, "LLM_BASE_URL", "https://api.openai.com/v1") or "https://api.openai.com/v1"
        # Normalise trailing slash: the client appends /chat/completions.
        base_url = base_url.rstrip("/")
        api_key = _text(source, "LLM_API_KEY", "") or ""
        model = _text(source, "LLM_MODEL", "gpt-4o-mini") or "gpt-4o-mini"
        timeout = _float(source, "LLM_TIMEOUT_SECONDS", 60.0)
        if timeout <= 0:
            raise ValueError("LLM_TIMEOUT_SECONDS must be greater than zero")
        max_tokens = _int(source, "LLM_MAX_TOKENS", 600)
        if not 1 <= max_tokens <= 4000:
            raise ValueError("LLM_MAX_TOKENS must be between 1 and 4000")
        return cls(
            enabled=_bool(source, "LLM_ENABLED", False),
            base_url=base_url,
            api_key=api_key,
            model=model,
            timeout_seconds=timeout,
            max_tokens=max_tokens,
        )
