"""Risk helpers: stop, target, R:R, cost model.

Cost model (single contract used by live finalize + backtest):
  - Entry fill = market_open * (1 ± slippage_pct/100)  [slip once at entry]
  - Exit fill  = stop/target/time_price * (1 ∓ slippage_pct/100)  [slip once at exit]
  - Fee        = fee_pct of notional on each side (entry + exit)
  - Gross PnL  = price move only (using filled entry/exit prices that already embed slip)
  - Net PnL    = gross − 2*fee_pct   (fees only; slip is NOT subtracted again)

estimate_roundtrip_fee_pct returns fees only (2 * fee_pct).
estimate_roundtrip_cost_pct kept for pre-trade risk budget (fee+slip both sides)
when validating whether costs eat too much of risk distance — that is a budget
check, not the PnL deduction formula.
"""
from __future__ import annotations

from typing import Optional, Tuple

DEFAULT_FEE_PCT = 0.04       # percent of notional, per side
DEFAULT_SLIPPAGE_PCT = 0.02  # percent of price, per side


def estimate_roundtrip_fee_pct(fee_pct: float = DEFAULT_FEE_PCT) -> float:
    """Fees only, both sides — used when deducting from gross PnL."""
    return 2.0 * fee_pct


def estimate_roundtrip_cost_pct(
    fee_pct: float = DEFAULT_FEE_PCT,
    slippage_pct: float = DEFAULT_SLIPPAGE_PCT,
) -> float:
    """Pre-trade cost budget (fee+slip both sides) for validate_levels."""
    return 2.0 * (fee_pct + slippage_pct)


def apply_entry_slip(market_open: float, direction: str, slippage_pct: float) -> float:
    if direction == "long":
        return market_open * (1.0 + slippage_pct / 100.0)
    return market_open * (1.0 - slippage_pct / 100.0)


def apply_exit_slip(raw_exit: float, direction: str, slippage_pct: float) -> float:
    """Adverse exit slip: long sells lower, short covers higher."""
    if direction == "long":
        return raw_exit * (1.0 - slippage_pct / 100.0)
    return raw_exit * (1.0 + slippage_pct / 100.0)


def compute_rr(
    entry: float,
    stop: float,
    target: float,
    direction: str,
) -> Optional[float]:
    if entry is None or stop is None or target is None:
        return None
    if direction == "long":
        risk = entry - stop
        reward = target - entry
    else:
        risk = stop - entry
        reward = entry - target
    if risk <= 0 or reward <= 0:
        return None
    return reward / risk


def risk_pct_of_entry(entry: float, stop: float, direction: str) -> Optional[float]:
    if entry is None or stop is None or entry <= 0:
        return None
    if direction == "long":
        r = (entry - stop) / entry * 100.0
    else:
        r = (stop - entry) / entry * 100.0
    return r if r > 0 else None


def validate_levels(
    entry: float,
    stop: float,
    target: float,
    direction: str,
    min_rr: float = 1.2,
    max_cost_pct: float = 0.15,
    fee_pct: float = DEFAULT_FEE_PCT,
    slippage_pct: float = DEFAULT_SLIPPAGE_PCT,
) -> Tuple[bool, str, Optional[float]]:
    """Validate entry/stop/target geometry and cost budget."""
    if any(v is None or (isinstance(v, float) and (v != v or abs(v) == float("inf"))) for v in (entry, stop, target)):
        return False, "invalid_price_nan_or_inf", None
    if entry <= 0 or stop <= 0 or target <= 0:
        return False, "non_positive_price", None

    rr = compute_rr(entry, stop, target, direction)
    if rr is None:
        return False, "invalid_risk_or_reward_distance", None
    if rr < min_rr:
        return False, f"rr_below_minimum_{min_rr}", rr

    cost_budget = estimate_roundtrip_cost_pct(fee_pct, slippage_pct)
    if cost_budget > max_cost_pct:
        return False, f"roundtrip_cost_{cost_budget:.4f}_exceeds_max_{max_cost_pct}", rr

    rp = risk_pct_of_entry(entry, stop, direction)
    if rp is None or rp <= 0:
        return False, "zero_or_negative_risk", rr
    if cost_budget > rp * 0.65:
        return False, "cost_consumes_too_much_of_risk", rr
    return True, "ok", rr




def ensure_min_risk_stop(
    entry: float,
    stop: float,
    direction: str,
    min_risk_pct: float = 0.30,
) -> float:
    """Widen stop so risk distance is at least min_risk_pct of entry (scalp-friendly floor).

    On low-ATR short timeframes, structural stops can be tighter than round-trip costs;
    without a floor almost every setup fails cost_consumes_too_much_of_risk.
    """
    if entry is None or stop is None or entry <= 0:
        return stop
    floor = entry * (min_risk_pct / 100.0)
    if direction == "long":
        risk = entry - stop
        if risk < floor:
            return entry - floor
        return stop
    risk = stop - entry
    if risk < floor:
        return entry + floor
    return stop


def apply_entry_gap(
    signal_price: float,
    next_open: float,
    stop: float,
    target: float,
    direction: str,
    min_rr: float = 1.2,
    max_cost_pct: float = 0.15,
    fee_pct: float = DEFAULT_FEE_PCT,
    slippage_pct: float = DEFAULT_SLIPPAGE_PCT,
) -> Tuple[bool, str, float, Optional[float], Optional[float], Optional[float]]:
    """Compute slipped entry from next_open and re-validate levels.

    Returns (ok, reason, entry_fill, stop, target, rr).
    """
    entry = apply_entry_slip(next_open, direction, slippage_pct)
    if direction == "long" and entry <= stop:
        return False, "gap_through_stop", entry, stop, target, None
    if direction == "short" and entry >= stop:
        return False, "gap_through_stop", entry, stop, target, None

    ok, reason, rr = validate_levels(
        entry, stop, target, direction,
        min_rr=min_rr, max_cost_pct=max_cost_pct,
        fee_pct=fee_pct, slippage_pct=slippage_pct,
    )
    return ok, reason, entry, stop, target, rr


def stop_market_fill_price(
    direction: str,
    stop: float,
    bar_open: float,
    bar_high: float,
    bar_low: float,
) -> float | None:
    """Reference fill for a stop-market exit on one OHLC bar.

    Contract (stop-market):
      LONG:  stop below price. If open already <= stop (gap through), fill at open
             (worse than stop). Else if low <= stop, fill at stop.
      SHORT: stop above price. If open already >= stop, fill at open. Else if
             high >= stop, fill at stop.
      Returns None if stop was not triggered on this bar.
    """
    if direction == "long":
        if bar_open <= stop:
            return float(bar_open)
        if bar_low <= stop:
            return float(stop)
        return None
    if direction == "short":
        if bar_open >= stop:
            return float(bar_open)
        if bar_high >= stop:
            return float(stop)
        return None
    return None


def take_profit_fill_price(
    direction: str,
    target: float,
    bar_open: float,
    bar_high: float,
    bar_low: float,
) -> float | None:
    """LIMIT-order TP reference fill.

    LONG:  gap open >= target → fill at open (better); else high touches → target.
    SHORT: gap open <= target → fill at open (better); else low touches → target.
    Caller must NOT apply adverse exit slippage to this price (would invalidate limit).
    """
    if direction == "long":
        if bar_open >= target:
            return float(bar_open)
        if bar_high >= target:
            return float(target)
        return None
    if direction == "short":
        if bar_open <= target:
            return float(bar_open)
        if bar_low <= target:
            return float(target)
        return None
    return None
