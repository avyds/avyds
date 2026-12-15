"""OpenAI-compatible chat-completions client (thin wrapper over `openai`)."""
from __future__ import annotations

import json
from typing import Any, Mapping, Protocol


class LlmOffline(Exception):
    """Raised when the LLM cannot be contacted (disabled, missing dep, network)."""


class LlmClient(Protocol):
    def complete(self, messages: list[dict[str, str]]) -> str:
        ...


class OpenAiCompatClient:
    """POST to ``{base_url}/chat/completions`` via the official `openai` SDK."""

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        timeout_seconds: float = 15.0,
        max_tokens: int = 600,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model
        self.timeout_seconds = float(timeout_seconds)
        self.max_tokens = int(max_tokens)

    def complete(self, messages: list[dict[str, str]]) -> str:
        try:
            from openai import OpenAI
        except Exception as exc:  # pragma: no cover - missing optional dep
            raise LlmOffline("openai package is not installed") from exc
        try:
            client = OpenAI(
                base_url=self.base_url,
                api_key=self.api_key,
                timeout=self.timeout_seconds,
                max_retries=0,
            )
            response = client.chat.completions.create(
                model=self.model,
                messages=messages,  # type: ignore[arg-type]
                temperature=0,
                max_tokens=self.max_tokens,
                response_format={"type": "json_object"},
            )
        except Exception as exc:
            raise LlmOffline(str(exc)[:300] or "llm request failed") from exc
        try:
            content = response.choices[0].message.content or ""
        except Exception as exc:
            raise LlmOffline("empty llm response") from exc
        text = content.strip()
        if not text:
            raise LlmOffline("empty llm response")
        # Reject obvious non-JSON early so the caller maps it to invalid.
        try:
            parsed: Any = json.loads(text)
        except Exception as exc:
            raise ValueError(f"llm returned non-JSON: {text[:120]}") from exc
        if not isinstance(parsed, Mapping):
            raise ValueError("llm returned non-object JSON")
        return text
