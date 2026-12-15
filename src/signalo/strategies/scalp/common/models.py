"""Shared data models for scalp trading strategies."""
from __future__ import annotations

from dataclasses import dataclass, field, asdict
from enum import Enum
from typing import Any, Optional


class SignalType(str, Enum):
    LONG = "LONG"
    SHORT = "SHORT"
    WAIT = "WAIT"
    NO_SIGNAL = "NO_SIGNAL"


class DetectionStatus(str, Enum):
    VALID = "VALID"
    WAITING = "WAITING"
    NO_SIGNAL = "NO_SIGNAL"
    INVALID = "INVALID"
    EXPIRED = "EXPIRED"
    PENDING_ENTRY = "PENDING_ENTRY"  # pattern confirmed; next open not in data yet
    MISSED_ENTRY = "MISSED_ENTRY"  # entry bar already passed; not a live entry


@dataclass
class Level:
    price: float
    level_type: str
    touches: int = 1
    first_index: int = 0
    last_index: int = 0
    strength: float = 0.0
    tolerance: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class TradeSignal:
    """Unified signal model with explicit temporal contract.

    Temporal fields (all optional until a valid setup exists):
      signal_index / signal_timestamp  – bar that confirmed the setup (close)
      entry_index / entry_timestamp    – first executable bar (default: next open)
      entry_price                      – executable entry (next open ± slip model)
      signal_price                     – close of confirmation bar (reference only)
      expiry_index / expiry_timestamp  – optional signal lifetime end
    """
    signal: SignalType = SignalType.NO_SIGNAL
    status: DetectionStatus = DetectionStatus.NO_SIGNAL
    direction: Optional[str] = None

    # Prices
    signal_price: Optional[float] = None
    entry_price: Optional[float] = None
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    take_profit_2: Optional[float] = None
    risk_reward_ratio: Optional[float] = None

    # Temporal contract
    signal_index: Optional[int] = None
    signal_timestamp: Optional[str] = None
    entry_index: Optional[int] = None
    entry_timestamp: Optional[str] = None
    expiry_index: Optional[int] = None
    expiry_timestamp: Optional[str] = None

    confidence_score: float = 0.0
    reason: str = ""
    confirming_factors: list[str] = field(default_factory=list)
    rejecting_factors: list[str] = field(default_factory=list)
    related_levels: list[dict] = field(default_factory=list)
    indicators: dict[str, Any] = field(default_factory=dict)
    strategy_params: dict[str, Any] = field(default_factory=dict)
    estimated_cost_pct: float = 0.0
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        from signalo.strategies.scalp.common.lifecycle import is_active_opportunity, presentation_mode
        d = asdict(self)
        d["signal"] = self.signal.value if isinstance(self.signal, SignalType) else self.signal
        d["status"] = self.status.value if isinstance(self.status, DetectionStatus) else self.status
        manual = (self.indicators or {}).get("manual_signal")
        if isinstance(manual, dict):
            d["manual_signal_type"] = manual.get("classification")
            d["is_actionable"] = bool(manual.get("is_actionable", False))
            d["is_active_opportunity"] = d["is_actionable"]
            d["presentation_mode"] = (
                "actionable" if d["is_actionable"] else manual.get("classification", "preparation").lower()
            )
        else:
            d["is_active_opportunity"] = is_active_opportunity(self.status)
            d["presentation_mode"] = presentation_mode(self.status)
            d["is_actionable"] = False
        return d


@dataclass
class RunMeta:
    symbol: str
    timeframe: str
    strategy_name: str
    strategy_version: str
    analysis_candles: int
    chart_candles: int
    data_candles_used: int
    data_source: str
    run_id: str
    timestamp_utc: str
    chart_path: str = ""
    json_path: str = ""
    csv_path: str = ""
    # Extended candle accounting
    candles_requested: int = 0
    candles_received: int = 0
    candles_valid: int = 0
    candles_analyzed: int = 0
    candles_displayed: int = 0
    closed_candles_used: int = 0
    open_candle_included: bool = False
    open_candle_timestamp: Optional[str] = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
