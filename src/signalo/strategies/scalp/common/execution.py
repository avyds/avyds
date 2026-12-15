"""Shared execution helpers: finalize signal with entry-gap risk revalidation.

Used by strategy runners (live detect path). Backtest uses the same
apply_entry_gap from risk.py for identical validation rules.
"""
from __future__ import annotations

import pandas as pd

from .models import DetectionStatus, SignalType, TradeSignal
from .lifecycle import annotate_lifecycle, is_active_opportunity
from .risk import apply_entry_gap, DEFAULT_FEE_PCT, DEFAULT_SLIPPAGE_PCT


def finalize_signal_for_execution(
    signal: TradeSignal,
    df: pd.DataFrame,
    fee_pct: float = DEFAULT_FEE_PCT,
    slippage_pct: float = DEFAULT_SLIPPAGE_PCT,
    min_rr: float = 1.2,
    max_cost_pct: float = 0.15,
) -> TradeSignal:
    """Re-validate a VALID signal against next-bar open (entry model).

    - Non-VALID → unchanged
    - Next open not in dataset → PENDING_ENTRY (pattern ok, entry not filled)
    - apply_entry_gap may reject gap-through-stop / bad RR / cost
    """
    if signal.status != DetectionStatus.VALID:
        # Never upgrade EXPIRED/MISSED/WAITING here — only annotate lifecycle flags
        return annotate_lifecycle(signal)
    if signal.direction not in ("long", "short"):
        return signal
    if signal.stop_loss is None or signal.take_profit is None:
        signal.status = DetectionStatus.NO_SIGNAL
        signal.signal = SignalType.NO_SIGNAL
        signal.reason = "missing_stop_or_target"
        signal.rejecting_factors = list(signal.rejecting_factors) + ["missing_stop_or_target"]
        return signal

    entry_idx = signal.entry_index
    if entry_idx is None and signal.signal_index is not None:
        entry_idx = signal.signal_index + 1

    if entry_idx is None or entry_idx >= len(df):
        # Pattern confirmed but executable open not in history
        signal.status = DetectionStatus.PENDING_ENTRY
        signal.warnings = list(signal.warnings) + [
            "entry_open_not_yet_available",
            "risk_finalization_pending_next_bar_open",
        ]
        signal.reason = (signal.reason or "pattern_confirmed") + "|pending_entry_open"
        # Keep signal direction labels for chart, but do not claim filled entry
        return signal

    # If entry bar is strictly before the last closed bar, the live entry window has passed
    last_i = len(df) - 1
    if entry_idx < last_i:
        signal.status = DetectionStatus.MISSED_ENTRY
        signal.warnings = list(signal.warnings) + [
            "entry_bar_already_passed",
            f"entry_index={entry_idx}_last={last_i}",
        ]
        signal.reason = (signal.reason or "pattern_confirmed") + "|missed_entry"
        # Keep historical prices for reporting but do not claim live entry
        signal.entry_index = entry_idx
        if "open_time" in df.columns:
            signal.entry_timestamp = str(df["open_time"].iloc[entry_idx])
        signal.entry_price = round(float(df["open"].iloc[entry_idx]), 8)
        return signal

    next_open = float(df["open"].iloc[entry_idx])
    signal_price = signal.signal_price if signal.signal_price is not None else (
        float(df["close"].iloc[signal.signal_index]) if signal.signal_index is not None else next_open
    )

    ok, reason, entry, stop, target, rr = apply_entry_gap(
        signal_price=signal_price,
        next_open=next_open,
        stop=float(signal.stop_loss),
        target=float(signal.take_profit),
        direction=signal.direction,
        min_rr=min_rr,
        max_cost_pct=max_cost_pct,
        fee_pct=fee_pct,
        slippage_pct=slippage_pct,
    )

    signal.entry_index = entry_idx
    if "open_time" in df.columns:
        signal.entry_timestamp = str(df["open_time"].iloc[entry_idx])
    signal.entry_price = round(entry, 8)
    signal.stop_loss = round(stop, 8)
    signal.take_profit = round(target, 8)
    signal.risk_reward_ratio = round(rr, 3) if rr is not None else None

    if not ok:
        signal.status = DetectionStatus.NO_SIGNAL
        signal.signal = SignalType.NO_SIGNAL
        signal.reason = f"entry_rejected_{reason}"
        signal.rejecting_factors = list(signal.rejecting_factors) + [reason]
        signal.warnings = list(signal.warnings) + [f"apply_entry_gap:{reason}"]
    return signal
