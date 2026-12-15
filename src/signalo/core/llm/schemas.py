"""Strict schema for the raw LLM JSON answer (pre-wire validation)."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

LlmDirection = Literal["long", "short", "stayout", "unknown"]


class LlmRawOutput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    direction: str = Field(min_length=1, max_length=16)
    confidence_pct: float = Field(ge=0, le=100)
    summary_fa: str = Field(min_length=1, max_length=800)
    reasons: list[str] = Field(default_factory=list, max_length=5)
    risks: list[str] = Field(default_factory=list, max_length=5)

    @field_validator("direction")
    @classmethod
    def _direction(cls, value: str) -> str:
        text = str(value or "").strip().lower()
        if text in {"long", "buy", "up", "bullish"}:
            return "long"
        if text in {"short", "sell", "down", "bearish"}:
            return "short"
        if text in {"stayout", "stay_out", "neutral", "flat", "no_trade", "no-trade"}:
            return "stayout"
        if text in {"unknown", ""}:
            return "unknown"
        # Anything else is suspicious -> unknown rather than guessing.
        return "unknown"

    @field_validator("reasons", "risks")
    @classmethod
    def _items(cls, value: list[str]) -> list[str]:
        cleaned: list[str] = []
        for item in value or []:
            text = str(item or "").strip()
            if text:
                cleaned.append(text[:200])
            if len(cleaned) >= 5:
                break
        return cleaned

    @field_validator("summary_fa")
    @classmethod
    def _summary(cls, value: str) -> str:
        return str(value or "").strip()[:800]
