"""LLM advisory package (OpenAI-compatible, opt-in, non-numeric).

The LLM never participates in the numeric ensemble (target_price / signal /
risk). It only produces a grounded advisory block validated against a strict
JSON schema. Any failure degrades to a status block instead of raising.
"""
from __future__ import annotations

from signalo.core.llm.analyst import analyze_llm
from signalo.core.llm.config import LlmConfig

__all__ = ["LlmConfig", "analyze_llm"]
