from dataclasses import dataclass, field
from typing import Dict

@dataclass(frozen=True)
class TradingConfig:
    min_confidence: float = 0.65
    min_rr: float = 1.8
    max_uncertainty: float = 0.03
    min_data_quality: float = 0.90
    min_expected_value: float = 0.0
    risk_per_trade: float = 0.005
    max_position: float = 1.0
    max_notional: float = 100000.0
    max_leverage: float = 3.0
    max_portfolio_risk: float = 0.02
    atr_multiplier: float = 1.5
    signal_validity_minutes: int = 60
    mode: str = "PAPER"
    confidence_weights: Dict[str, float] = field(default_factory=lambda: {"probability": .25, "agreement": .15, "regime": .10, "mtf": .10, "data_quality": .15, "uncertainty": .10, "historical": .15})
