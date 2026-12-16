from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

class ProbabilitySet(BaseModel):
    long: float = Field(ge=0, le=1)
    short: float = Field(ge=0, le=1)
    flat: float = Field(ge=0, le=1)

class TradingDecision(BaseModel):
    asset: str
    timeframe: str
    decision: Literal["LONG", "SHORT", "WAIT", "NO_TRADE"]
    confidence: float = Field(ge=0, le=1)
    probabilities: ProbabilitySet
    expected_return: Optional[float] = None
    uncertainty: Optional[float] = None
    regime: str = "UNKNOWN"
    entry: Optional[Dict[str, float]] = None
    stop_loss: Optional[float] = None
    take_profit: List[float] = []
    risk_reward: Optional[float] = None
    position_size: Optional[float] = None
    recommended_leverage: Optional[float] = None
    risk_score: float = Field(default=1.0, ge=0, le=1)
    data_quality_score: float = Field(default=0.0, ge=0, le=1)
    model_agreement: float = Field(default=0.0, ge=0, le=1)
    system_reliability: float = Field(default=0.0, ge=0, le=1)
    signal_validity_minutes: int = 0
    decision_reason: List[str] = []
    warnings: List[str] = []
    audit: Dict[str, Any] = {}

class HealthResponse(BaseModel):
    data_source: str = "unknown"
    data_freshness: Optional[str] = None
    model_status: str = "UNKNOWN"
    drift_status: str = "UNKNOWN"
    risk_status: str = "UNKNOWN"
    api_status: str = "ok"
    last_signal: Optional[str] = None
