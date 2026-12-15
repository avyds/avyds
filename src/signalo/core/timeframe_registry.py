"""Canonical Binance Spot Kline intervals and timeframe resolution.

The registry mirrors the interval enum documented by Binance Spot market-data
Kline endpoints.  It is deliberately kept separate from resampling: a
resampled internal series is never presented as a native Binance interval.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any


# Binance Spot Kline interval enum (official market-data endpoint).
BINANCE_INTERVALS: tuple[str, ...] = (
    "1s", "1m", "2m", "3m", "5m", "15m", "30m",
    "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M",
)

_FIXED_SECONDS = {
    "1s": 1, "1m": 60, "2m": 120, "3m": 180, "5m": 300,
    "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200,
    "4h": 14400, "6h": 21600, "8h": 28800, "12h": 43200,
    "1d": 86400, "3d": 259200, "1w": 604800,
}

# Preserve the strategy's explicitly defined practical HTF choices.  No
# arithmetic multiplication or "first larger interval" fallback is used.
STRATEGY_HTF_MAP: dict[str, str] = {
    "1s": "1m", "1m": "5m", "2m": "15m", "3m": "15m",
    "5m": "15m", "15m": "1h", "30m": "2h", "1h": "4h",
    "2h": "12h", "4h": "12h", "6h": "1d", "8h": "1d",
    "12h": "1d", "1d": "1w", "3d": "1w", "1w": "1M",
}


@dataclass(frozen=True)
class TimeframeResolution:
    value: str
    valid: bool
    rank: int | None
    reason: str
    is_calendar: bool = False


def normalize_timeframe(value: str) -> str:
    text = str(value or "").strip()
    if text.upper() in {"1MO", "1MONTH"}:
        text = "1M"
    # Binance uses lowercase m for minutes and uppercase M for month.
    if text.endswith("H"):
        text = text[:-1] + "h"
    if text.endswith("D"):
        text = text[:-1] + "d"
    if text.endswith("W"):
        text = text[:-1] + "w"
    if text.endswith("S"):
        text = text[:-1] + "s"
    return text


def resolve_binance_timeframe(value: str) -> TimeframeResolution:
    normalized = normalize_timeframe(value)
    if normalized not in BINANCE_INTERVALS:
        return TimeframeResolution(normalized, False, None, "INVALID_TIMEFRAME")
    return TimeframeResolution(
        normalized, True, BINANCE_INTERVALS.index(normalized), "VALID",
        normalized == "1M",
    )


def validate_binance_timeframe(value: str) -> dict[str, Any]:
    result = resolve_binance_timeframe(value)
    return {
        "valid": result.valid,
        "status": "VALID" if result.valid else "INVALID_TIMEFRAME",
        "timeframe": result.value,
        "canonical": result.value if result.valid else None,
        "rank": result.rank,
        "is_calendar": result.is_calendar,
        "registry": "BINANCE_SPOT_KLINE",
        "supported_intervals": list(BINANCE_INTERVALS),
        "reason": result.reason,
    }


def compare_timeframes(left: str, right: str) -> int:
    a, b = resolve_binance_timeframe(left), resolve_binance_timeframe(right)
    if not a.valid or not b.valid:
        raise ValueError("INVALID_TIMEFRAME")
    return (a.rank > b.rank) - (a.rank < b.rank)


def is_higher_timeframe(ltf: str, htf: str) -> bool:
    return compare_timeframes(ltf, htf) < 0


def next_higher_timeframe(ltf: str, strategy_defined: str | None = None) -> str:
    base = resolve_binance_timeframe(ltf)
    if not base.valid:
        raise ValueError("INVALID_TIMEFRAME")
    candidate = normalize_timeframe(strategy_defined) if strategy_defined else STRATEGY_HTF_MAP.get(base.value)
    if candidate is None or not resolve_binance_timeframe(candidate).valid:
        raise ValueError("INVALID_HTF_MAPPING")
    if not is_higher_timeframe(base.value, candidate):
        raise ValueError("HTF_MUST_BE_HIGHER")
    return candidate


def timeframe_duration_seconds(value: str) -> int | None:
    """Return fixed duration; calendar month intentionally has no fake duration."""
    result = resolve_binance_timeframe(value)
    if not result.valid:
        raise ValueError("INVALID_TIMEFRAME")
    return None if result.is_calendar else _FIXED_SECONDS[result.value]
