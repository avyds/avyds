"""Central signal lifecycle rules shared by detect, JSON, CSV, and chart.

Active opportunity (may be presented as a current trade idea):
  - VALID: pattern confirmed and entry rules passed (or pending finalization on next open)
  - PENDING_ENTRY: pattern confirmed; next open not yet in data — still "active" as setup,
    but NOT a filled trade

Never active (must not be offered as a live entry):
  - EXPIRED: max signal age exceeded
  - MISSED_ENTRY: entry bar already passed
  - WAITING: setup incomplete
  - NO_SIGNAL / INVALID: no setup

Rules:
  - No layer may upgrade EXPIRED/MISSED_ENTRY to VALID.
  - Presence of entry_price / SL / TP alone does not make a signal active.
  - Chart/JSON/CSV must all read is_active_opportunity from this module.
"""
from __future__ import annotations

from typing import FrozenSet

from .models import DetectionStatus, SignalType, TradeSignal

# Statuses that may be shown as a *current* opportunity (not necessarily filled).
ACTIVE_OPPORTUNITY_STATUSES: FrozenSet[DetectionStatus] = frozenset({
    DetectionStatus.VALID,
    DetectionStatus.PENDING_ENTRY,
})

# Historical annotation allowed (levels/prices visible) but never as live trade.
HISTORICAL_STATUSES: FrozenSet[DetectionStatus] = frozenset({
    DetectionStatus.EXPIRED,
    DetectionStatus.MISSED_ENTRY,
})


def status_value(status) -> str:
    return status.value if isinstance(status, DetectionStatus) else str(status)


def is_active_opportunity(status) -> bool:
    if isinstance(status, str):
        try:
            status = DetectionStatus(status)
        except ValueError:
            return False
    return status in ACTIVE_OPPORTUNITY_STATUSES


def is_historical_annotation(status) -> bool:
    if isinstance(status, str):
        try:
            status = DetectionStatus(status)
        except ValueError:
            return False
    return status in HISTORICAL_STATUSES


def presentation_mode(status) -> str:
    """Chart/UI mode: active | historical | waiting | none."""
    if is_active_opportunity(status):
        return "active"
    if is_historical_annotation(status):
        return "historical"
    sv = status_value(status)
    if sv == DetectionStatus.WAITING.value:
        return "waiting"
    return "none"


def annotate_lifecycle(signal: TradeSignal) -> TradeSignal:
    """Attach derived lifecycle fields used by all output layers.

    Does not change status. Never upgrades expired/missed to valid.
    """
    active = is_active_opportunity(signal.status)
    mode = presentation_mode(signal.status)
    # Store on indicators dict for backward-compatible to_dict consumers
    ind = dict(signal.indicators or {})
    ind["is_active_opportunity"] = active
    ind["presentation_mode"] = mode
    ind["lifecycle_note"] = (
        "active_setup" if active
        else "historical_only_not_tradable" if mode == "historical"
        else "no_active_setup"
    )
    signal.indicators = ind

    # Safety: if somehow status is EXPIRED but signal type still LONG/SHORT,
    # keep direction for history but do not imply active trade via signal enum alone.
    if signal.status in (DetectionStatus.EXPIRED, DetectionStatus.MISSED_ENTRY):
        # Leave direction for historical chart; signal type may stay LONG/SHORT for context
        # but consumers must check is_active_opportunity.
        if "expired_or_missed_not_tradable" not in signal.warnings:
            signal.warnings = list(signal.warnings) + ["expired_or_missed_not_tradable"]
    return signal


def assert_not_reactivated(before: DetectionStatus, after: DetectionStatus) -> None:
    """Guard used in tests / debug: expired must not become valid."""
    if before in (DetectionStatus.EXPIRED, DetectionStatus.MISSED_ENTRY):
        if after in ACTIVE_OPPORTUNITY_STATUSES:
            raise AssertionError(
                f"Illegal lifecycle upgrade: {before.value} → {after.value}"
            )
