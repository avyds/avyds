"""Pydantic v2 models and parsers for the Signalo wire contracts v1.

This module is intentionally pure: it performs no I/O and imports only the
standard library and Pydantic. Redis, HTTP clients, and application modules
must not be imported here.
"""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from enum import Enum
from typing import Annotated, Any, Literal, TypeVar

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_serializer,
    model_validator,
)

CONTRACT_ERROR_CODE = "CONTRACT_ERROR"


class ContractError(Exception):
    """Raised when a wire payload does not satisfy the v1 contract."""

    code = CONTRACT_ERROR_CODE

    def __init__(self, message: str = "contract validation failed") -> None:
        super().__init__(message)
        self.message = message


def _to_utc(value: datetime) -> datetime:
    """Normalize timestamps to timezone-aware UTC values."""
    if value.tzinfo is None or value.utcoffset() is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


UtcDateTime = Annotated[datetime, AfterValidator(_to_utc)]
ModelName = Annotated[str, Field(min_length=1, max_length=64)]
RiskNote = Annotated[str, Field(max_length=500)]


class _ContractModel(BaseModel):
    """Shared strict configuration for every wire model."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    @model_serializer(mode="wrap")
    def _omit_optional_none(self, handler: Any) -> Any:
        """Keep optional fields absent, while preserving required nullables.

        JSON Schema treats an optional property and a property set to null
        differently. Optional fields therefore disappear from the payload;
        required nullable fields (for example model prediction) stay as null.
        """
        data = handler(self)
        if isinstance(data, dict):
            for name, field in type(self).model_fields.items():
                if not field.is_required() and data.get(name) is None:
                    data.pop(name, None)
        return data


# ---------------------------------------------------------------------------
# Enums
# ---------------------------------------------------------------------------


class Market(str, Enum):
    CRYPTO = "crypto"
    FOREX = "forex"
    STOCK = "stock"


class Timeframe(str, Enum):
    M1 = "1m"
    M5 = "5m"
    M15 = "15m"
    M30 = "30m"
    H1 = "1h"
    H4 = "4h"
    H12 = "12h"
    D1 = "1d"


class Session(str, Enum):
    UTC = "utc"
    NEW_YORK = "new_york"
    JAPAN = "japan"
    CALIFORNIA = "california"
    ENGLAND = "england"
    LONDON = "london"


class AnalysisKind(str, Enum):
    TECHNICAL = "technical"
    FUNDAMENTAL = "fundamental"
    CANDLE = "candle"
    INDICATOR = "indicator"


class Method(str, Enum):
    ML = "ml"
    DL = "dl"


class ResultStatus(str, Enum):
    RUNNING = "RUNNING"
    OK = "OK"
    ERROR = "ERROR"


class SignalOperation(str, Enum):
    LONG = "long"
    SHORT = "short"
    STAYOUT = "stayout"


class RiskLevel(str, Enum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class ModelKind(str, Enum):
    TECHNICAL = "technical"
    FUNDAMENTAL = "fundamental"
    CANDLE_PATTERN = "candle_pattern"
    INDICATOR = "indicator"


class ModelDirection(str, Enum):
    UP = "up"
    DOWN = "down"
    FLAT = "flat"


class WarningCode(str, Enum):
    NEWS_OFFLINE = "NEWS_OFFLINE"
    SERIES_TRUNCATED = "SERIES_TRUNCATED"
    DATA_SOURCE_UNKNOWN = "DATA_SOURCE_UNKNOWN"
    MODEL_ERROR = "MODEL_ERROR"
    LEVERAGE_DATASET_MISSING = "LEVERAGE_DATASET_MISSING"
    LLM_UNAVAILABLE = "LLM_UNAVAILABLE"


# ---------------------------------------------------------------------------
# Requests and job messages
# ---------------------------------------------------------------------------


class ForecastRequest(_ContractModel):
    market: Market
    symbol: str = Field(
        min_length=1,
        max_length=32,
        pattern=r"^[A-Za-z0-9._=/-]+$",
    )
    timeframe: Timeframe
    analysis: list[AnalysisKind] = Field(min_length=1, max_length=4)
    method: list[Method] = Field(min_length=1, max_length=2)
    candles: int = Field(ge=100, le=5000)
    session: Session = Session.UTC
    strategy: str | None = Field(
        default=None, min_length=1, max_length=64, pattern=r"^[A-Za-z0-9_-]+$"
    )
    includeLlm: bool = Field(default=False)

    @field_validator("analysis")
    @classmethod
    def _analysis_must_be_unique(
        cls, value: list[AnalysisKind]
    ) -> list[AnalysisKind]:
        if len(value) != len(set(value)):
            raise ValueError("analysis must be unique")
        return value

    @field_validator("method")
    @classmethod
    def _method_must_be_unique(cls, value: list[Method]) -> list[Method]:
        if len(value) != len(set(value)):
            raise ValueError("method must be unique")
        return value


class JobMessage(_ContractModel):
    schemaVersion: Literal["job.v1"]
    jobId: str = Field(min_length=1, max_length=128)
    userId: str = Field(min_length=1, max_length=128)
    planTier: str = Field(min_length=1, max_length=32)
    request: ForecastRequest
    requestedAt: UtcDateTime
    attempt: int = Field(ge=0)


# ---------------------------------------------------------------------------
# Forecast result
# ---------------------------------------------------------------------------


class ForecastMeta(_ContractModel):
    engineVersion: str = Field(min_length=1, max_length=32)
    createdAt: UtcDateTime
    market: Market
    symbol: str = Field(
        min_length=1,
        max_length=32,
        pattern=r"^[A-Za-z0-9._=/-]+$",
    )
    timeframe: Timeframe
    session: Session
    analysis: list[AnalysisKind] = Field(min_length=1, max_length=4)
    methods: list[Method] = Field(min_length=1, max_length=2)
    dataSource: str = Field(min_length=1, max_length=64)
    candlesRequested: int = Field(ge=100, le=5000)
    candlesUsed: int = Field(ge=0, le=5000)
    durationMs: int = Field(ge=0)

    @field_validator("analysis")
    @classmethod
    def _analysis_must_be_unique(
        cls, value: list[AnalysisKind]
    ) -> list[AnalysisKind]:
        if len(value) != len(set(value)):
            raise ValueError("analysis must be unique")
        return value

    @field_validator("methods")
    @classmethod
    def _methods_must_be_unique(cls, value: list[Method]) -> list[Method]:
        if len(value) != len(set(value)):
            raise ValueError("methods must be unique")
        return value


class PriceInfo(_ContractModel):
    current: float
    target: float
    changePct: float


class Candle(_ContractModel):
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float = Field(ge=0)


class IndicatorPoint(_ContractModel):
    time: int
    value: float


class SeriesIndicators(_ContractModel):
    ema12: list[IndicatorPoint] = Field(max_length=300)
    ema26: list[IndicatorPoint] = Field(max_length=300)
    bbUpper: list[IndicatorPoint] = Field(max_length=300)
    bbLower: list[IndicatorPoint] = Field(max_length=300)
    rsi14: list[IndicatorPoint] = Field(default_factory=list, max_length=300)
    macd: list[IndicatorPoint] = Field(default_factory=list, max_length=300)
    macdSignal: list[IndicatorPoint] = Field(default_factory=list, max_length=300)
    macdHistogram: list[IndicatorPoint] = Field(default_factory=list, max_length=300)
    vwap: list[IndicatorPoint] = Field(default_factory=list, max_length=300)


class ForecastSeries(_ContractModel):
    limit: int = Field(ge=1, le=300)
    totalCandles: int = Field(ge=0, le=5000)
    truncated: bool
    candles: list[Candle] = Field(max_length=300)
    indicators: SeriesIndicators


class IndicatorsLatest(_ContractModel):
    ema12: float | None
    ema26: float | None
    macd: float | None
    rsi14: float | None
    atr14: float | None
    bbWidth: float | None
    channelPos: float | None


class Levels(_ContractModel):
    support: list[float] = Field(max_length=5)
    resistance: list[float] = Field(max_length=5)
    pivot: float


class Signal(_ContractModel):
    operation: SignalOperation
    confidencePct: float = Field(ge=0, le=100)
    riskReward: float = Field(ge=0)
    entry: float
    stopLoss: float
    takeProfits: list[float] = Field(max_length=3)
    suggestedLeverage: float = Field(ge=1, le=5)
    appliedLeverage: float = Field(ge=1, le=5)


class Risk(_ContractModel):
    level: RiskLevel
    riskPerUnit: float = Field(ge=0)
    notes: list[RiskNote] = Field(max_length=10)


class ModelMetrics(_ContractModel):
    r2: float
    mae: float = Field(ge=0)
    rmse: float = Field(ge=0)
    directionAccuracy: float = Field(ge=0, le=1)


class ModelItem(_ContractModel):
    name: str = Field(min_length=1, max_length=64)
    kind: ModelKind
    method: Method
    prediction: float | None
    direction: ModelDirection
    metrics: ModelMetrics | None = None
    passed: bool
    included: bool
    error: str | None = Field(default=None, max_length=500)


class Models(_ContractModel):
    accepted: list[ModelName] = Field(max_length=20)
    rejected: list[ModelName] = Field(max_length=20)
    items: list[ModelItem] = Field(max_length=20)

    @field_validator("accepted", "rejected")
    @classmethod
    def _model_names_must_be_unique(cls, value: list[str]) -> list[str]:
        if len(value) != len(set(value)):
            raise ValueError("model names must be unique")
        return value


class QualityGate(_ContractModel):
    usedModels: int = Field(ge=0, le=20)
    totalModels: int = Field(ge=0, le=20)
    allPassed: bool
    policy: str = Field(min_length=1, max_length=200)


class WarningItem(_ContractModel):
    code: WarningCode
    message: str = Field(min_length=1, max_length=500)


# ---------------------------------------------------------------------------
# Strategy metadata and chart overlays (optional extensions of forecast.v1)
# ---------------------------------------------------------------------------

ChartTone = Literal[
    "bullish", "bearish", "neutral", "entry", "stop", "target",
    "support", "resistance", "level", "warning", "prediction",
]
ChartStyle = Literal["solid", "dashed", "dotted"]


class StrategyEntryOrder(_ContractModel):
    price: float
    riskFraction: float | None = Field(default=None, ge=0)
    status: str | None = Field(default=None, max_length=64)
    orderType: str | None = Field(default=None, max_length=64)


class StrategyInfo(_ContractModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=128)
    family: str = Field(min_length=1, max_length=64)
    status: str = Field(min_length=1, max_length=64)
    actionability: str = Field(min_length=1, max_length=32)
    direction: str = Field(min_length=1, max_length=32)
    setupState: str = Field(min_length=1, max_length=64)
    confidencePct: float | None = Field(default=None, ge=0, le=100)
    riskReward: float | None = Field(default=None, ge=0)
    entryOrders: list[StrategyEntryOrder] = Field(default_factory=list, max_length=10)
    reasons: list[str] = Field(default_factory=list, max_length=10)
    warnings: list[str] = Field(default_factory=list, max_length=20)


class ChartPriceLine(_ContractModel):
    price: float
    title: str = Field(min_length=1, max_length=64)
    tone: ChartTone = "level"
    style: ChartStyle = "solid"
    axisLabel: bool = True


class ChartLevel(_ContractModel):
    price: float
    kind: str = Field(min_length=1, max_length=32)
    label: str = Field(min_length=1, max_length=64)
    touches: int | None = Field(default=None, ge=0)


class ChartPoint(_ContractModel):
    time: int
    value: float


class ChartZone(_ContractModel):
    startTime: int
    endTime: int
    low: float
    high: float
    label: str = Field(min_length=1, max_length=64)
    tone: ChartTone = "neutral"
    opacity: float = Field(default=0.12, ge=0, le=1)


class ChartSegment(_ContractModel):
    startTime: int
    startPrice: float
    endTime: int
    endPrice: float
    label: str = Field(default="", max_length=64)
    tone: ChartTone = "level"
    style: ChartStyle = "solid"


class ChartMarker(_ContractModel):
    time: int
    position: Literal["aboveBar", "belowBar", "inBar"] = "aboveBar"
    shape: Literal["circle", "square", "arrowUp", "arrowDown"] = "circle"
    tone: ChartTone = "level"
    text: str = Field(default="", max_length=64)


class ChartLine(_ContractModel):
    id: str = Field(min_length=1, max_length=64)
    label: str = Field(min_length=1, max_length=64)
    tone: ChartTone = "level"
    style: ChartStyle = "solid"
    points: list[ChartPoint] = Field(max_length=300)


class ChartPatternKeyPoint(_ContractModel):
    time: int
    price: float
    label: str = Field(default="", max_length=64)


class ChartBoundaryLine(_ContractModel):
    startTime: int
    startPrice: float
    endTime: int
    endPrice: float
    type: str = Field(default="line", max_length=32)


class ChartPattern(_ContractModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=128)
    direction: str = Field(default="", max_length=32)
    status: str = Field(default="", max_length=32)
    confidence: float | None = Field(default=None, ge=0, le=1)
    startTime: int
    endTime: int
    keyPoints: list[ChartPatternKeyPoint] = Field(default_factory=list, max_length=30)
    boundaryLines: list[ChartBoundaryLine] = Field(default_factory=list, max_length=10)


class ChartFibonacciAnchor(_ContractModel):
    startTime: int
    endTime: int
    startPrice: float
    endPrice: float


class ChartFibonacciLevel(_ContractModel):
    ratio: float
    price: float


class ChartGoldenZone(_ContractModel):
    low: float
    high: float


class ChartFibonacci(_ContractModel):
    direction: str = Field(default="", max_length=32)
    anchor: ChartFibonacciAnchor
    levels: list[ChartFibonacciLevel] = Field(max_length=10)
    goldenZone: ChartGoldenZone | None = None


class ChartOrderBlock(_ContractModel):
    startTime: int
    endTime: int
    low: float
    high: float
    label: str = Field(min_length=1, max_length=64)
    tone: ChartTone = "warning"


class ChartPrediction(_ContractModel):
    time: int
    price: float
    direction: str = Field(default="", max_length=32)
    label: str = Field(min_length=1, max_length=64)


class ChartCandleHighlight(_ContractModel):
    time: int
    tone: ChartTone = "neutral"
    label: str = Field(default="", max_length=64)


class ChartOverlay(_ContractModel):
    priceLines: list[ChartPriceLine] = Field(default_factory=list, max_length=20)
    levels: list[ChartLevel] = Field(default_factory=list, max_length=20)
    zones: list[ChartZone] = Field(default_factory=list, max_length=20)
    segments: list[ChartSegment] = Field(default_factory=list, max_length=40)
    markers: list[ChartMarker] = Field(default_factory=list, max_length=60)
    lines: list[ChartLine] = Field(default_factory=list, max_length=6)
    patterns: list[ChartPattern] = Field(default_factory=list, max_length=20)
    fibonacci: ChartFibonacci | None = None
    orderBlock: ChartOrderBlock | None = None
    channel: list[ChartLine] = Field(default_factory=list, max_length=3)
    candleHighlights: list[ChartCandleHighlight] = Field(default_factory=list, max_length=60)
    prediction: ChartPrediction | None = None


class LlmAnalysis(_ContractModel):
    """Advisory LLM block (optional). Never affects numeric signal/target."""

    status: Literal["ok", "disabled", "offline", "insufficient_data", "invalid"]
    direction: Literal["long", "short", "stayout", "unknown"]
    confidencePct: float = Field(ge=0, le=100)
    summaryFa: str = Field(min_length=1, max_length=800)
    reasons: list[str] = Field(default_factory=list, max_length=5)
    risks: list[str] = Field(default_factory=list, max_length=5)
    model: str = Field(min_length=1, max_length=64)
    promptVersion: str = Field(min_length=1, max_length=32)
    inputHash: str | None = Field(default=None, min_length=1, max_length=64)
    latencyMs: int = Field(ge=0)


class ForecastResult(_ContractModel):
    schemaVersion: Literal["forecast.v1"]
    meta: ForecastMeta
    price: PriceInfo
    series: ForecastSeries
    indicatorsLatest: IndicatorsLatest
    levels: Levels
    signal: Signal
    risk: Risk
    models: Models
    qualityGate: QualityGate
    warnings: list[WarningItem] = Field(max_length=20)
    strategy: StrategyInfo | None = None
    chart: ChartOverlay | None = None
    llm: LlmAnalysis | None = None


# ---------------------------------------------------------------------------
# Result envelope
# ---------------------------------------------------------------------------


class ResultError(_ContractModel):
    code: str = Field(pattern=r"^[A-Z][A-Z0-9_]*$", max_length=64)
    message: str = Field(min_length=1, max_length=500)
    retryable: bool


class ResultEnvelope(_ContractModel):
    schemaVersion: Literal["result.v1"]
    jobId: str = Field(min_length=1, max_length=128)
    status: ResultStatus
    attempt: int = Field(ge=0)
    producedAt: UtcDateTime
    durationMs: int = Field(ge=0)
    result: ForecastResult | None = None
    error: ResultError | None = None

    @model_validator(mode="after")
    def _validate_status_payload(self) -> "ResultEnvelope":
        if self.status == ResultStatus.OK:
            if self.result is None:
                raise ValueError("status OK requires result")
            if self.error is not None:
                raise ValueError("status OK forbids error")
        elif self.status == ResultStatus.ERROR:
            if self.error is None:
                raise ValueError("status ERROR requires error")
            if self.result is not None:
                raise ValueError("status ERROR forbids result")
        elif self.result is not None or self.error is not None:
            raise ValueError("status RUNNING forbids result and error")
        return self


# ---------------------------------------------------------------------------
# API error and DLQ
# ---------------------------------------------------------------------------


class ApiErrorDetail(_ContractModel):
    code: str = Field(pattern=r"^[A-Z][A-Z0-9_]*$", max_length=64)
    message: str = Field(min_length=1, max_length=500)
    details: dict[str, Any] | None = None
    requestId: str = Field(min_length=1, max_length=128)


class ApiError(_ContractModel):
    error: ApiErrorDetail


class DlqEntry(_ContractModel):
    schemaVersion: Literal["dlq.v1"]
    sourceStream: str = Field(min_length=1, max_length=128)
    sourceId: str = Field(min_length=1, max_length=128)
    reason: str = Field(min_length=1, max_length=500)
    originalPayload: Any
    failedAt: UtcDateTime


# ---------------------------------------------------------------------------
# Parsers and serialization
# ---------------------------------------------------------------------------

Payload = str | bytes | dict[str, Any]
ModelT = TypeVar("ModelT", bound=BaseModel)


def _reject_json_constant(value: str) -> None:
    raise ContractError("payload contains a non-finite number")


def _decode_payload(payload: Payload) -> Any:
    if isinstance(payload, dict):
        return payload
    if isinstance(payload, bytes):
        try:
            payload = payload.decode("utf-8")
        except UnicodeDecodeError:
            raise ContractError("payload is not valid UTF-8") from None
    if isinstance(payload, str):
        try:
            return json.loads(payload, parse_constant=_reject_json_constant)
        except ContractError:
            raise
        except json.JSONDecodeError:
            raise ContractError("payload is not valid JSON") from None
    raise ContractError("payload must be a string, bytes, or dict")


def _assert_finite_json(value: Any, seen: set[int] | None = None) -> None:
    """Reject non-finite floats anywhere in an already-decoded payload."""
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ContractError("payload contains a non-finite number")
        return
    if isinstance(value, dict):
        if seen is None:
            seen = set()
        marker = id(value)
        if marker in seen:
            raise ContractError("payload contains a cyclic structure")
        seen.add(marker)
        try:
            for key, item in value.items():
                if not isinstance(key, str):
                    raise ContractError("payload object keys must be strings")
                _assert_finite_json(item, seen)
        finally:
            seen.remove(marker)
        return
    if isinstance(value, (list, tuple)):
        if seen is None:
            seen = set()
        marker = id(value)
        if marker in seen:
            raise ContractError("payload contains a cyclic structure")
        seen.add(marker)
        try:
            for item in value:
                _assert_finite_json(item, seen)
        finally:
            seen.remove(marker)


def _parse_payload(
    payload: Payload,
    model: type[ModelT],
    label: str,
) -> ModelT:
    try:
        data = _decode_payload(payload)
        _assert_finite_json(data)
        return model.model_validate(data)
    except ContractError:
        raise
    except Exception:
        # Never include the original payload or Pydantic input reprs.
        raise ContractError(f"invalid {label} payload") from None


def parse_request(payload: Payload) -> ForecastRequest:
    return _parse_payload(payload, ForecastRequest, "forecast request")


def parse_job(payload: Payload) -> JobMessage:
    return _parse_payload(payload, JobMessage, "job message")


def parse_result(payload: Payload) -> ResultEnvelope:
    return _parse_payload(payload, ResultEnvelope, "result envelope")


def parse_forecast_result(payload: Payload) -> ForecastResult:
    return _parse_payload(payload, ForecastResult, "forecast result")


def parse_api_error(payload: Payload) -> ApiError:
    return _parse_payload(payload, ApiError, "api error")


def parse_dlq(payload: Payload) -> DlqEntry:
    return _parse_payload(payload, DlqEntry, "dlq entry")


def to_payload(model: BaseModel) -> str:
    try:
        payload = model.model_dump(mode="json")
        return json.dumps(
            payload,
            separators=(",", ":"),
            ensure_ascii=False,
            allow_nan=False,
        )
    except ContractError:
        raise
    except Exception:
        # Keep serialization errors safe and free of model data.
        raise ContractError("model could not be serialized") from None
