"""Orchestrator: grounding + call + strict validation + safe fallback.

Never raises for LLM reasons: every path returns a status dict that the
forecast pipeline can embed as ``legacy["llm"]``. Only programming errors
(type misuse) may raise.
"""
from __future__ import annotations

import json
import re
import time
from typing import Any, Mapping

from signalo.core.llm.client import LlmClient, LlmOffline, OpenAiCompatClient
from signalo.core.llm.config import LlmConfig
from signalo.core.llm.context import build_llm_context, context_hash
from signalo.core.llm.prompts import PROMPT_VERSION, build_messages
from signalo.core.llm.schemas import LlmRawOutput

VALID_STATUSES = ("ok", "disabled", "offline", "insufficient_data", "invalid")

_PERSIAN_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

# A trade level (target/entry/stop) followed by a number is exactly what the
# model is forbidden to invent; the numeric engine owns those values.
_INVENTED_LEVEL = re.compile(
    r"(?:هدف|تارگت|حد\s*ضرر|استاپ|ورود|target|entry|stop[\s_-]*loss|take[\s_-]*profit)"
    r"[^\d\n]{0,14}\d",
    re.IGNORECASE,
)


def _invented_trade_number(texts: list[str]) -> bool:
    for text in texts:
        normalized = str(text or "").translate(_PERSIAN_DIGITS)
        if _INVENTED_LEVEL.search(normalized):
            return True
    return False


def _disabled_block(reason: str, model: str, prompt_version: str = PROMPT_VERSION) -> dict[str, Any]:
    return {
        "status": "disabled",
        "direction": "unknown",
        "confidence_pct": 0.0,
        "summary_fa": reason,
        "reasons": [],
        "risks": [],
        "model": model[:64],
        "prompt_version": prompt_version,
        "input_hash": None,
        "latency_ms": 0,
    }


def _status_block(
    status: str,
    *,
    model: str,
    input_hash: str | None,
    latency_ms: int,
    summary_fa: str,
    direction: str = "unknown",
    confidence_pct: float = 0.0,
    reasons: list[str] | None = None,
    risks: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "status": status,
        "direction": direction,
        "confidence_pct": float(max(0.0, min(100.0, confidence_pct))),
        "summary_fa": str(summary_fa or "")[:800],
        "reasons": list(reasons or [])[:5],
        "risks": list(risks or [])[:5],
        "model": model[:64],
        "prompt_version": PROMPT_VERSION,
        "input_hash": input_hash,
        "latency_ms": max(0, int(latency_ms)),
    }


def analyze_llm(
    df,
    *,
    market: str,
    symbol: str,
    timeframe: str,
    current_price: float,
    news: Mapping[str, Any] | None = None,
    model_results: Mapping[str, Any] | None = None,
    accepted_names: list[str] | None = None,
    indicator_snapshot: Mapping[str, Any] | None = None,
    config: LlmConfig | None = None,
    client: LlmClient | None = None,
) -> dict[str, Any]:
    """Build the advisory LLM block (never raises for LLM failures)."""
    cfg = config or LlmConfig.from_env()
    model_name = cfg.sanitized_model()

    if not cfg.enabled:
        return _disabled_block("LLM is disabled (opt-in).", model_name)
    if not cfg.is_configured():
        return _disabled_block("LLM is not configured (missing API key/model).", model_name)

    try:
        n = int(len(df)) if hasattr(df, "__len__") else 0
    except Exception:
        n = 0
    if n < 50:
        return _status_block(
            "insufficient_data",
            model=model_name,
            input_hash=None,
            latency_ms=0,
            summary_fa="داده کافی برای تحلیل تکمیلی وجود ندارد.",
        )

    try:
        context = build_llm_context(
            df,
            market=market,
            symbol=symbol,
            timeframe=timeframe,
            current_price=float(current_price),
            news=news,
            model_results=model_results,
            accepted_names=accepted_names,
            indicator_snapshot=indicator_snapshot,
        )
        digest = context_hash(context)
    except Exception:
        return _status_block(
            "invalid",
            model=model_name,
            input_hash=None,
            latency_ms=0,
            summary_fa="خطا در آماده‌سازی زمینه تحلیل تکمیلی.",
            risks=["زمینه تحلیل نامعتبر بود."],
        )

    messages = build_messages(context)
    active: LlmClient | OpenAiCompatClient = client or OpenAiCompatClient(
        base_url=cfg.base_url,
        api_key=cfg.api_key,
        model=cfg.model,
        timeout_seconds=cfg.timeout_seconds,
        max_tokens=cfg.max_tokens,
    )
    started = time.monotonic()
    try:
        raw_text = active.complete(messages)
    except LlmOffline:
        return _status_block(
            "offline",
            model=model_name,
            input_hash=digest,
            latency_ms=int((time.monotonic() - started) * 1000),
            summary_fa="سرویس تحلیل تکمیلی در دسترس نیست؛ نتیجه عددی بدون تغییر باقی ماند.",
            risks=["اتصال به سرویس LLM برقرار نشد."],
        )
    except Exception:
        return _status_block(
            "invalid",
            model=model_name,
            input_hash=digest,
            latency_ms=int((time.monotonic() - started) * 1000),
            summary_fa="پاسخ تحلیل تکمیلی نامعتبر بود و نادیده گرفته شد.",
        )
    latency_ms = int((time.monotonic() - started) * 1000)

    try:
        payload = json.loads(raw_text)
        validated = LlmRawOutput.model_validate(payload)
    except Exception:
        return _status_block(
            "invalid",
            model=model_name,
            input_hash=digest,
            latency_ms=latency_ms,
            summary_fa="پاسخ تحلیل تکمیلی نامعتبر بود و نادیده گرفته شد.",
        )

    summary = validated.summary_fa.strip()
    if not summary:
        return _status_block(
            "invalid",
            model=model_name,
            input_hash=digest,
            latency_ms=latency_ms,
            summary_fa="پاسخ تحلیل تکمیلی خالی بود و نادیده گرفته شد.",
        )
    if _invented_trade_number([summary, *validated.reasons, *validated.risks]):
        return _status_block(
            "invalid",
            model=model_name,
            input_hash=digest,
            latency_ms=latency_ms,
            summary_fa="پاسخ مشاور شامل سطح معاملاتی ساخته‌شده بود و برای جلوگیری از گمراهی نادیده گرفته شد.",
            risks=["سطح معاملاتی باید فقط از موتور عددی بیاید."],
        )
    return _status_block(
        "ok",
        model=model_name,
        input_hash=digest,
        latency_ms=latency_ms,
        summary_fa=summary,
        direction=validated.direction,
        confidence_pct=float(validated.confidence_pct),
        reasons=list(validated.reasons),
        risks=list(validated.risks),
    )
