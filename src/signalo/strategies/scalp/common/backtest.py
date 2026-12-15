"""Sequential backtest engine — shared risk rules with live finalize path.

Cost model:
  entry_fill = open * (1 ± slip)
  exit_fill  = raw_exit * (1 ∓ slip)   # adverse
  gross_pnl  = direction move using fills
  net_pnl    = gross − 2*fee_pct       # fees only; slip already in fills

Drawdown:
  equity starts at INITIAL_EQUITY (100 units of %-notional)
  after each closed trade equity += net_pnl_pct
  peak tracks max equity from the start (including initial)
  DD% = (peak − equity) / INITIAL_EQUITY * 100  reported as percent of initial capital

Simultaneous SL+TP on one bar → conservative loss (documented).
TP order type: LIMIT (fill at limit or better; no adverse slip).
SL order type: STOP-MARKET (gap uses open; then adverse exit slip once).
Time-exit (max hold) → closed trade with exit_reason=time_exit; included in net PnL.
Open-at-end → not closed; unrealized tracked separately, not in net PnL.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Optional

import numpy as np
import pandas as pd

from .risk import (
    apply_entry_gap,
    apply_exit_slip,
    estimate_roundtrip_fee_pct,
    estimate_roundtrip_cost_pct,
    stop_market_fill_price,
    take_profit_fill_price,
    DEFAULT_FEE_PCT,
    DEFAULT_SLIPPAGE_PCT,
)

INITIAL_EQUITY = 100.0  # units of %-notional; DD measured vs this base
# Financial outcome classification tolerance on net_pnl_pct (percent of notional)
OUTCOME_TOLERANCE = 1e-9


def classify_outcome(net_pnl_pct: float, tolerance: float = OUTCOME_TOLERANCE) -> str:
    """Map realized net PnL to win / loss / breakeven. Independent of exit_reason."""
    if net_pnl_pct > tolerance:
        return "win"
    if net_pnl_pct < -tolerance:
        return "loss"
    return "breakeven"



@dataclass
class Trade:
    direction: str
    signal_index: int
    entry_index: int
    entry_price: float
    stop: float
    target: float
    exit_index: Optional[int] = None
    exit_price: Optional[float] = None
    outcome: str = "open"  # win | loss | breakeven | open
    exit_reason: str = ""  # take_profit | stop_loss | time_exit | end_of_data | rejected
    gross_pnl_pct: float = 0.0
    net_pnl_pct: float = 0.0
    bars_held: int = 0
    fee_pct_total: float = 0.0
    unrealized_pnl_pct: float = 0.0


@dataclass
class BacktestResult:
    trades: list = field(default_factory=list)
    total_signals: int = 0
    executed_trades: int = 0
    closed_trades: int = 0
    open_trades: int = 0
    time_exits: int = 0
    tp_exits: int = 0
    sl_exits: int = 0
    rejected_signals: int = 0
    winning_trades: int = 0
    losing_trades: int = 0
    breakeven_trades: int = 0
    win_rate: Optional[float] = None
    gross_profit_pct: float = 0.0
    gross_loss_pct: float = 0.0
    net_profit_pct: float = 0.0
    profit_factor: Optional[float] = None
    expectancy_pct: Optional[float] = None
    max_drawdown_pct: float = 0.0
    avg_bars: Optional[float] = None
    long_stats: dict = field(default_factory=dict)
    short_stats: dict = field(default_factory=dict)
    notes: list = field(default_factory=list)
    cost_model: dict = field(default_factory=dict)
    equity_model: dict = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        def _r(v):
            if v is None:
                return None
            if isinstance(v, float):
                if np.isinf(v) or np.isnan(v):
                    return None
                return round(v, 6)
            return v

        return {
            "total_signals": self.total_signals,
            "executed_trades": self.executed_trades,
            "closed_trades": self.closed_trades,
            "open_trades": self.open_trades,
            "time_exits": self.time_exits,
            "tp_exits": self.tp_exits,
            "sl_exits": self.sl_exits,
            "rejected_signals": self.rejected_signals,
            "winning_trades": self.winning_trades,
            "losing_trades": self.losing_trades,
            "breakeven_trades": self.breakeven_trades,
            "win_rate": _r(self.win_rate),
            "gross_profit_pct": _r(self.gross_profit_pct),
            "gross_loss_pct": _r(self.gross_loss_pct),
            "net_profit_pct": _r(self.net_profit_pct),
            "profit_factor": _r(self.profit_factor),
            "expectancy_pct": _r(self.expectancy_pct),
            "max_drawdown_pct": _r(self.max_drawdown_pct),
            "avg_bars": _r(self.avg_bars),
            "long_stats": self.long_stats,
            "short_stats": self.short_stats,
            "cost_model": self.cost_model,
            "equity_model": self.equity_model,
            "notes": self.notes,
            "win_rate_definition": (
                "winning_trades / closed_trades; "
                "outcome from net_pnl_pct vs OUTCOME_TOLERANCE (not exit_reason); "
                "closed = win+loss+breakeven including time_exit; open-at-end excluded"
            ),
            "outcome_tolerance": OUTCOME_TOLERANCE,
            "simultaneous_sl_tp_policy": "conservative_stop_loss_first",
        }


def run_backtest(
    df: pd.DataFrame,
    signal_fn: Callable[[pd.DataFrame, int], Optional[dict]],
    fee_pct: float = DEFAULT_FEE_PCT,
    slippage_pct: float = DEFAULT_SLIPPAGE_PCT,
    max_hold_bars: int = 30,
    min_rr: float = 1.2,
    max_cost_pct: float = 0.15,
) -> BacktestResult:
    """signal_fn(df, i) → {direction, stop, target, signal_index?} | {rejected: True} | None.

    Uses apply_entry_gap for the same entry validation as live finalize path.
    """
    trades: list[Trade] = []
    rejected = 0
    total_signals = 0
    i = 0
    n = len(df)
    fee_total = estimate_roundtrip_fee_pct(fee_pct)

    while i < n - 1:
        sig = signal_fn(df, i)
        if not sig:
            i += 1
            continue
        if sig.get("rejected"):
            rejected += 1
            total_signals += 1
            i += 1
            continue
        if sig.get("direction") not in ("long", "short"):
            i += 1
            continue

        total_signals += 1
        direction = sig["direction"]
        signal_index = int(sig.get("signal_index", i))
        # Temporal integrity: no future leakage, entry is next bar
        if signal_index < 0 or signal_index >= n:
            rejected += 1
            i += 1
            continue
        if signal_index > i:
            # signal claims future bar relative to scan cursor → reject
            rejected += 1
            i += 1
            continue
        entry_idx = signal_index + 1
        if entry_idx >= n:
            rejected += 1
            i += 1
            continue

        next_open = float(df["open"].iloc[entry_idx])
        stop = float(sig["stop"])
        target = float(sig["target"])
        signal_price = float(sig.get("signal_price", df["close"].iloc[signal_index]))

        ok, reason, entry, stop, target, rr = apply_entry_gap(
            signal_price=signal_price,
            next_open=next_open,
            stop=stop,
            target=target,
            direction=direction,
            min_rr=min_rr,
            max_cost_pct=max_cost_pct,
            fee_pct=fee_pct,
            slippage_pct=slippage_pct,
        )
        if not ok:
            rejected += 1
            i = entry_idx
            continue

        trade = Trade(
            direction=direction,
            signal_index=signal_index,
            entry_index=entry_idx,
            entry_price=entry,
            stop=stop,
            target=target,
            fee_pct_total=fee_total,
        )

        # Hold window: bars [entry_idx, entry_idx + max_hold_bars) inclusive of entry.
        # Contract: max_hold_bars = number of bars from entry inclusive that may be held.
        # After that many bars without SL/TP → time_exit at last bar of window.
        # If data ends before the window is complete → open / end_of_data.
        hold_end_exclusive = entry_idx + max_hold_bars  # first index NOT allowed
        scan_end = min(hold_end_exclusive, n)
        exited = False
        for j in range(entry_idx, scan_end):
            o = float(df["open"].iloc[j])
            h = float(df["high"].iloc[j])
            l = float(df["low"].iloc[j])
            sl_ref = stop_market_fill_price(direction, stop, o, h, l)
            tp_ref = take_profit_fill_price(direction, target, o, h, l)

            # Gap-aware priority:
            # - If open already through TP (favorable gap) → TP at open/better; SL later in bar irrelevant.
            # - If open already through SL (adverse gap) → stop-market at open; TP later irrelevant.
            # - If open is between levels and both touched intrabar → conservative SL first.
            open_through_tp = (
                (direction == "long" and o >= target) or
                (direction == "short" and o <= target)
            )
            open_through_sl = (
                (direction == "long" and o <= stop) or
                (direction == "short" and o >= stop)
            )
            if open_through_tp and tp_ref is not None:
                trade.exit_reason = "take_profit"
                trade.exit_index = j
                trade.exit_price = float(tp_ref)  # limit: open or target, no adverse slip
                exited = True
                break
            if open_through_sl and sl_ref is not None:
                trade.exit_reason = "stop_loss"
                trade.exit_index = j
                trade.exit_price = apply_exit_slip(sl_ref, direction, slippage_pct)
                exited = True
                break
            if sl_ref is not None and tp_ref is not None:
                # Open between levels; OHLC order unknown → conservative SL
                trade.exit_reason = "stop_loss"
                trade.exit_index = j
                trade.exit_price = apply_exit_slip(sl_ref, direction, slippage_pct)
                exited = True
                break
            if sl_ref is not None:
                trade.exit_reason = "stop_loss"
                trade.exit_index = j
                trade.exit_price = apply_exit_slip(sl_ref, direction, slippage_pct)
                exited = True
                break
            if tp_ref is not None:
                trade.exit_reason = "take_profit"
                trade.exit_index = j
                trade.exit_price = float(tp_ref)
                exited = True
                break

        if not exited:
            if hold_end_exclusive <= n:
                # Full max-hold window was available in data → forced time exit
                j = hold_end_exclusive - 1
                raw_exit = float(df["close"].iloc[j])
                trade.exit_index = j
                trade.exit_price = apply_exit_slip(raw_exit, direction, slippage_pct)
                trade.exit_reason = "time_exit"
            else:
                # Data ended before max-hold window completed → still open
                trade.exit_index = n - 1
                mark = float(df["close"].iloc[n - 1])
                trade.exit_price = mark
                trade.outcome = "open"
                trade.exit_reason = "end_of_data"
                if direction == "long":
                    trade.unrealized_pnl_pct = (mark - entry) / entry * 100.0 - fee_total
                else:
                    trade.unrealized_pnl_pct = (entry - mark) / entry * 100.0 - fee_total

        trade.bars_held = (trade.exit_index or entry_idx) - entry_idx + 1
        # Financial classification from net PnL only (exit_reason stays independent).
        # outcome defaults to "open"; only end_of_data keeps that — all other exits are realized.
        if trade.exit_reason == "end_of_data":
            trade.outcome = "open"
        else:
            if direction == "long":
                trade.gross_pnl_pct = (trade.exit_price - entry) / entry * 100.0
            else:
                trade.gross_pnl_pct = (entry - trade.exit_price) / entry * 100.0
            trade.net_pnl_pct = trade.gross_pnl_pct - fee_total
            trade.outcome = classify_outcome(trade.net_pnl_pct)

        trades.append(trade)
        i = (trade.exit_index or entry_idx) + 1

    return _summarize(trades, rejected, total_signals, fee_pct, slippage_pct, fee_total)


def _summarize(
    trades: list[Trade],
    rejected: int,
    total_signals: int,
    fee_pct: float,
    slippage_pct: float,
    fee_total: float,
) -> BacktestResult:
    res = BacktestResult(
        trades=trades,
        total_signals=total_signals,
        rejected_signals=rejected,
        cost_model={
            "fee_pct_per_side": fee_pct,
            "slippage_pct_per_side": slippage_pct,
            "fee_roundtrip_pct": fee_total,
            "slip_in_fill_prices": True,
            "net_pnl_formula": "gross_from_filled_prices - 2*fee_pct",
            "no_double_slip": True,
            "tp_order_type": "limit",
            "sl_order_type": "stop_market",
            "tp_no_adverse_slip": True,
        },
        equity_model={
            "initial_equity": INITIAL_EQUITY,
            "unit": "percent_notional",
            "dd_formula": "(peak_equity - equity) / initial_equity * 100",
            "open_trades_excluded_from_realized_equity": True,
        },
    )
    res.executed_trades = len(trades)
    closed = [t for t in trades if t.outcome in ("win", "loss", "breakeven")]
    open_t = [t for t in trades if t.outcome == "open"]
    res.closed_trades = len(closed)
    res.open_trades = len(open_t)
    res.winning_trades = sum(1 for t in closed if t.outcome == "win")
    res.losing_trades = sum(1 for t in closed if t.outcome == "loss")
    res.breakeven_trades = sum(1 for t in closed if t.outcome == "breakeven")
    res.time_exits = sum(1 for t in trades if t.exit_reason == "time_exit")
    res.tp_exits = sum(1 for t in trades if t.exit_reason == "take_profit")
    res.sl_exits = sum(1 for t in trades if t.exit_reason == "stop_loss")

    if res.closed_trades > 0:
        res.win_rate = res.winning_trades / res.closed_trades
        nets = [t.net_pnl_pct for t in closed]
        res.expectancy_pct = float(np.mean(nets))
        res.avg_bars = float(np.mean([t.bars_held for t in closed]))
        res.net_profit_pct = float(sum(nets))
    else:
        res.notes.append("No closed trades in window")

    # Profit Factor from GROSS PnL sign of closed trades (not net outcome).
    # A trade with positive gross but negative net (fees) still counts as gross profit.
    gp = sum(t.gross_pnl_pct for t in closed if t.gross_pnl_pct > 0)
    gl = abs(sum(t.gross_pnl_pct for t in closed if t.gross_pnl_pct < 0))
    res.gross_profit_pct = float(gp)
    res.gross_loss_pct = float(gl)
    if gl > 0:
        res.profit_factor = float(gp / gl)
    elif gp > 0:
        res.profit_factor = None
        res.notes.append("profit_factor undefined (no gross loss); null")
    else:
        res.profit_factor = None

    # Equity curve with initial capital — fixes zero-DD on first loss
    equity = INITIAL_EQUITY
    peak = INITIAL_EQUITY
    max_dd = 0.0
    for t in closed:
        equity += t.net_pnl_pct
        if equity > peak:
            peak = equity
        dd = (peak - equity) / INITIAL_EQUITY * 100.0
        if dd > max_dd:
            max_dd = dd
    res.max_drawdown_pct = max_dd

    for side in ("long", "short"):
        st = [t for t in closed if t.direction == side]
        if st:
            w = sum(1 for t in st if t.outcome == "win")
            setattr(res, f"{side}_stats", {
                "n": len(st),
                "wins": w,
                "win_rate": w / len(st),
                "net_pct": sum(t.net_pnl_pct for t in st),
            })
        else:
            setattr(res, f"{side}_stats", {"n": 0})

    if res.closed_trades < 10:
        res.notes.append("Low closed-trade count; illustrative only, not statistically robust")
    return res
