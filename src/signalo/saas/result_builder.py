"""Map a legacy forecast result to the frozen ForecastResult v1 contract.

This module is pure: it performs no I/O and no network access. It only reads
the supplied DataFrame, legacy mapping, and request.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Mapping

import pandas as pd

import signalo
from signalo.core.indi import indicators
from signalo.saas.contracts import (
    Candle,
    ForecastMeta,
    ForecastRequest,
    ForecastResult,
    ForecastSeries,
    IndicatorPoint,
    IndicatorsLatest,
    Levels,
    LlmAnalysis,
    Method,
    ModelDirection,
    ModelItem,
    ModelKind,
    ModelMetrics,
    Models,
    PriceInfo,
    QualityGate,
    Risk,
    RiskLevel,
    SeriesIndicators,
    Signal,
    SignalOperation,
    WarningCode,
    WarningItem,
    to_payload,
)

DEFAULT_POLICY = "only explicit passed=true models enter target ensemble"

MODEL_KINDS = {
    "technical": ModelKind.TECHNICAL,
    "fundamental": ModelKind.FUNDAMENTAL,
    "candle": ModelKind.CANDLE_PATTERN,
    "pattern": ModelKind.CANDLE_PATTERN,
    "candle_pattern": ModelKind.CANDLE_PATTERN,
    "indicator": ModelKind.INDICATOR,
    "indi": ModelKind.INDICATOR,
}

INDICATOR_COLUMNS = {
    "ema12": "ema12",
    "ema26": "ema26",
    "bbUpper": "bb_upper",
    "bbLower": "bb_lower",
    "rsi14": "rsi14",
    "macd": "macd",
    "macdSignal": "macd_signal",
}


class ResultTooLargeError(ValueError):
    code = "RESULT_TOO_LARGE"


def _finite(value: Any, default: float | None = None) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return number if math.isfinite(number) else default


def _clamp(value: Any, low: float, high: float, default: float) -> float:
    number = _finite(value, default)
    return min(high, max(low, number))


def _clamp_int(value: Any, low: int, high: int, default: int) -> int:
    number = _finite(value)
    if number is None:
        return default
    return int(min(high, max(low, number)))


def _safe_str(value: Any, max_length: int, default: str = "") -> str:
    text = default if value is None else str(value).strip()
    if not text:
        text = default
    return text[:max_length]


def _as_mapping(value: Any) -> Mapping[str, Any]:
    return value if isinstance(value, Mapping) else {}


def _as_list(value: Any) -> list[Any]:
    return list(value) if isinstance(value, (list, tuple)) else []


def _as_llm(value: Any) -> LlmAnalysis | None:
    """Validate the advisory LLM block; return None when absent/invalid."""
    if value is None:
        return None
    if not isinstance(value, Mapping):
        return None
    try:
        status = str(value.get("status") or "").strip().lower()
        if status not in {"ok", "disabled", "offline", "insufficient_data", "invalid"}:
            return None
        direction = str(value.get("direction") or "unknown").strip().lower()
        if direction not in {"long", "short", "stayout", "unknown"}:
            direction = "unknown"
        confidence = _finite(value.get("confidence_pct"), 0.0) or 0.0
        summary = str(value.get("summary_fa") or "").strip()[:800]
        if not summary:
            return None
        reasons = [str(item).strip()[:200] for item in _as_list(value.get("reasons")) if str(item).strip()][:5]
        risks = [str(item).strip()[:200] for item in _as_list(value.get("risks")) if str(item).strip()][:5]
        model = str(value.get("model") or "unknown")[:64] or "unknown"
        prompt_version = str(value.get("prompt_version") or "llm-prompt-v1")[:32]
        input_hash = value.get("input_hash")
        input_hash = str(input_hash)[:64] if input_hash else None
        try:
            latency = max(0, int(value.get("latency_ms") or 0))
        except (TypeError, ValueError):
            latency = 0
        return LlmAnalysis(
            status=status,  # type: ignore[arg-type]
            direction=direction,  # type: ignore[arg-type]
            confidencePct=max(0.0, min(100.0, float(confidence))),
            summaryFa=summary,
            reasons=reasons,
            risks=risks,
            model=model,
            promptVersion=prompt_version,
            inputHash=input_hash,
            latencyMs=latency,
        )
    except Exception:
        return None


def _unix_seconds(value: Any) -> int | None:
    try:
        if pd.api.types.is_number(value) and not isinstance(value, bool):
            ts = pd.to_datetime(value, unit="s", utc=True, errors="coerce")
        else:
            ts = pd.to_datetime(value, utc=True, errors="coerce")
    except (TypeError, ValueError, OverflowError):
        return None
    if pd.isna(ts):
        return None
    if getattr(ts, "tzinfo", None) is None:
        ts = ts.tz_localize("UTC")
    try:
        return int(ts.timestamp())
    except (ValueError, OverflowError):
        return None


def _last_indicator(indicator_df: pd.DataFrame | None, column: str) -> float | None:
    if indicator_df is None or column not in indicator_df.columns or len(indicator_df) == 0:
        return None
    return _finite(indicator_df[column].iloc[-1])


def _filter_model_names(values: Any, allowed: set[str]) -> list[str]:
    result: list[str] = []
    for value in _as_list(values):
        name = str(value)[:64]
        if name in allowed and name not in result:
            result.append(name)
            if len(result) >= 20:
                break
    return result


def build_forecast_result(
    legacy_result: Mapping[str, Any],
    df: pd.DataFrame,
    request: ForecastRequest,
    *,
    duration_ms: int,
    created_at: datetime | None = None,
    series_limit: int = 300,
    max_bytes: int = 512 * 1024,
) -> ForecastResult:
    row_count = len(df)
    limit = _clamp_int(series_limit, 1, 300, 300)
    data_source = _safe_str(
        legacy_result.get("data_source") or "unknown",
        64,
        "unknown",
    )

    current = _finite(legacy_result.get("current_price"))
    if current is None and row_count:
        current = _finite(df.iloc[-1].get("close"))
    if current is None:
        current = 0.0

    target = _finite(legacy_result.get("target_price"), current)
    if target is None:
        target = current
    change_pct = (
        (target - current) / current * 100 if current != 0 else 0.0
    )
    if not math.isfinite(change_pct):
        change_pct = 0.0

    legacy_risk = _as_mapping(legacy_result.get("risk"))
    operation_text = str(legacy_risk.get("operation") or "stayout").lower()
    operation = (
        SignalOperation(operation_text)
        if operation_text in {item.value for item in SignalOperation}
        else SignalOperation.STAYOUT
    )
    entry = _finite(legacy_risk.get("entry"), current)
    if entry is None:
        entry = current
    stop_loss = _finite(legacy_risk.get("stop_loss"), entry)
    if stop_loss is None:
        stop_loss = entry
    take_profits = [
        value
        for value in (
            _finite(item) for item in _as_list(legacy_risk.get("take_profits"))
        )
        if value is not None
    ][:3]

    leverage_analysis = _as_mapping(legacy_result.get("leverage_analysis"))
    suggested_leverage = _clamp(
        leverage_analysis.get("recommended_leverage"),
        1.0,
        5.0,
        1.0,
    )
    applied_leverage = _clamp(
        leverage_analysis.get("applied_leverage"),
        1.0,
        5.0,
        1.0,
    )

    signal = Signal(
        operation=operation,
        confidencePct=_clamp(
            legacy_risk.get("confidence_pct"),
            0.0,
            100.0,
            0.0,
        ),
        riskReward=max(
            0.0,
            _finite(legacy_risk.get("risk_reward"), 0.0) or 0.0,
        ),
        entry=entry,
        stopLoss=stop_loss,
        takeProfits=take_profits,
        suggestedLeverage=suggested_leverage,
        appliedLeverage=applied_leverage,
    )

    risk_level_text = str(
        leverage_analysis.get("risk_level") or "medium"
    ).lower()
    risk_level = (
        RiskLevel(risk_level_text)
        if risk_level_text in {item.value for item in RiskLevel}
        else RiskLevel.MEDIUM
    )
    notes = [
        text
        for text in (
            _safe_str(reason, 500)
            for reason in _as_list(leverage_analysis.get("reasons"))[:10]
        )
        if text
    ]
    risk_per_unit = _finite(abs(entry - stop_loss), 0.0) or 0.0
    risk = Risk(
        level=risk_level,
        riskPerUnit=max(0.0, risk_per_unit),
        notes=notes,
    )

    start = max(0, row_count - limit)
    candles: list[Candle] = []
    candle_positions: list[tuple[int, int]] = []
    for position in range(start, row_count):
        row = df.iloc[position]
        time_value = _unix_seconds(row.get("open_time"))
        open_value = _finite(row.get("open"))
        high_value = _finite(row.get("high"))
        low_value = _finite(row.get("low"))
        close_value = _finite(row.get("close"))
        if time_value is None:
            continue
        if (
            open_value is None
            or high_value is None
            or low_value is None
            or close_value is None
        ):
            continue
        volume = _finite(row.get("volume"), 0.0) or 0.0
        candles.append(
            Candle(
                time=time_value,
                open=open_value,
                high=high_value,
                low=low_value,
                close=close_value,
                volume=max(0.0, volume),
            )
        )
        candle_positions.append((time_value, position))

    indicator_df: pd.DataFrame | None
    try:
        indicator_df = indicators(df)
    except Exception:
        indicator_df = None

    indicator_points: dict[str, list[IndicatorPoint]] = {
        key: [] for key in (*INDICATOR_COLUMNS, "macdHistogram")
    }
    if indicator_df is not None:
        for time_value, position in candle_positions:
            if position >= len(indicator_df):
                continue
            row = indicator_df.iloc[position]
            for key, column in INDICATOR_COLUMNS.items():
                value = _finite(row.get(column))
                if value is not None:
                    indicator_points[key].append(
                        IndicatorPoint(time=time_value, value=value)
                    )
            macd_value = _finite(row.get("macd"))
            signal_value = _finite(row.get("macd_signal"))
            if macd_value is not None and signal_value is not None:
                indicator_points["macdHistogram"].append(
                    IndicatorPoint(time=time_value, value=macd_value - signal_value)
                )

    series = ForecastSeries(
        limit=limit,
        totalCandles=min(row_count, 5000),
        truncated=row_count > limit,
        candles=candles,
        indicators=SeriesIndicators(
            ema12=indicator_points["ema12"],
            ema26=indicator_points["ema26"],
            bbUpper=indicator_points["bbUpper"],
            bbLower=indicator_points["bbLower"],
            rsi14=indicator_points["rsi14"],
            macd=indicator_points["macd"],
            macdSignal=indicator_points["macdSignal"],
            macdHistogram=indicator_points["macdHistogram"],
        ),
    )

    indicators_latest = IndicatorsLatest(
        ema12=_last_indicator(indicator_df, "ema12"),
        ema26=_last_indicator(indicator_df, "ema26"),
        macd=_last_indicator(indicator_df, "macd"),
        rsi14=_last_indicator(indicator_df, "rsi14"),
        atr14=_last_indicator(indicator_df, "atr14"),
        bbWidth=_last_indicator(indicator_df, "bb_width"),
        channelPos=_last_indicator(indicator_df, "channel_pos"),
    )

    recent = df.tail(20) if row_count else df
    support_values = [
        value
        for value in (_finite(item) for item in recent.get("low", []))
        if value is not None
    ]
    resistance_values = [
        value
        for value in (_finite(item) for item in recent.get("high", []))
        if value is not None
    ]
    support = [min(support_values)] if support_values else []
    resistance = [max(resistance_values)] if resistance_values else []

    pivot = current
    if row_count:
        last_row = df.iloc[-1]
        last_high = _finite(last_row.get("high"))
        last_low = _finite(last_row.get("low"))
        last_close = _finite(last_row.get("close"))
        if (
            last_high is not None
            and last_low is not None
            and last_close is not None
        ):
            pivot = (last_high + last_low + last_close) / 3

    levels = Levels(
        support=support,
        resistance=resistance,
        pivot=pivot,
    )

    legacy_models = _as_mapping(legacy_result.get("models"))
    accuracy = _as_mapping(legacy_result.get("test_accuracy"))
    accepted_names = {
        str(value)[:64]
        for value in _as_list(legacy_result.get("accepted_models"))
    }

    items: list[ModelItem] = []
    item_names: list[str] = []
    for raw_key, raw_model in legacy_models.items():
        if len(items) >= 20:
            break
        raw_name = str(raw_key)
        if "_" not in raw_name:
            continue
        method_key, kind_key = raw_name.split("_", 1)
        if method_key not in {"ml", "dl"}:
            continue
        kind = MODEL_KINDS.get(kind_key)
        if kind is None:
            continue

        name = raw_name[:64]
        model = _as_mapping(raw_model)
        prediction = _finite(model.get("prediction"))
        if prediction is None or prediction == current:
            direction = ModelDirection.FLAT
        elif prediction > current:
            direction = ModelDirection.UP
        else:
            direction = ModelDirection.DOWN

        metric_source = _as_mapping(accuracy.get(raw_name)) or model
        r2 = _finite(metric_source.get("r2"))
        mae = _finite(metric_source.get("mae"))
        rmse = _finite(metric_source.get("rmse"))
        direction_accuracy = _finite(
            metric_source.get("direction_accuracy")
        )
        metrics = None
        if (
            r2 is not None
            and mae is not None
            and rmse is not None
            and direction_accuracy is not None
        ):
            metrics = ModelMetrics(
                r2=r2,
                mae=max(0.0, mae),
                rmse=max(0.0, rmse),
                directionAccuracy=_clamp(direction_accuracy, 0.0, 1.0, 0.0),
            )

        raw_error = model.get("error")
        error_text = (
            _safe_str(raw_error, 500) or None
            if raw_error is not None
            else None
        )
        items.append(
            ModelItem(
                name=name,
                kind=kind,
                method=Method(method_key),
                prediction=prediction,
                direction=direction,
                metrics=metrics,
                passed=bool(model.get("passed")),
                included=name in accepted_names,
                error=error_text,
            )
        )
        item_names.append(name)

    allowed_names = set(item_names)
    models = Models(
        accepted=_filter_model_names(
            legacy_result.get("accepted_models"),
            allowed_names,
        ),
        rejected=_filter_model_names(
            legacy_result.get("rejected_models"),
            allowed_names,
        ),
        items=items,
    )

    quality_payload = _as_mapping(legacy_result.get("quality_gate"))
    used_models = _clamp_int(
        quality_payload.get(
            "used_models",
            quality_payload.get("usedModels"),
        ),
        0,
        20,
        sum(1 for item in items if item.included),
    )
    total_models = _clamp_int(
        quality_payload.get(
            "total_models",
            quality_payload.get("totalModels"),
        ),
        0,
        20,
        len(items),
    )
    all_passed = bool(
        quality_payload.get(
            "all_passed",
            quality_payload.get("allPassed", bool(used_models)),
        )
    )
    policy = _safe_str(
        quality_payload.get("policy"),
        200,
        DEFAULT_POLICY,
    )
    quality_gate = QualityGate(
        usedModels=used_models,
        totalModels=total_models,
        allPassed=all_passed,
        policy=policy,
    )

    warnings_by_code: dict[WarningCode, WarningItem] = {}

    def add_warning(code: WarningCode, message: str) -> None:
        if code not in warnings_by_code and len(warnings_by_code) < 20:
            warnings_by_code[code] = WarningItem(
                code=code,
                message=_safe_str(message, 500, "warning"),
            )

    news = _as_mapping(legacy_result.get("news"))
    total_news = _clamp_int(news.get("total_news"), 0, 2**31 - 1, 0)
    news_status = str(news.get("status") or "").upper()
    if total_news == 0 or news_status == "NEWS_OFFLINE":
        add_warning(
            WarningCode.NEWS_OFFLINE,
            "news feed unavailable; neutral sentiment used",
        )
    if row_count > limit:
        add_warning(
            WarningCode.SERIES_TRUNCATED,
            f"only the last {limit} candles are included",
        )
    if not data_source or data_source.lower() == "unknown":
        add_warning(
            WarningCode.DATA_SOURCE_UNKNOWN,
            "market data source is unknown",
        )
    if any(item.error for item in items):
        add_warning(
            WarningCode.MODEL_ERROR,
            "one or more models failed; see model errors",
        )
    if not _as_mapping(leverage_analysis.get("training_metrics")):
        add_warning(
            WarningCode.LEVERAGE_DATASET_MISSING,
            "leverage dataset is missing; rule-based leverage used",
        )
    llm_block = _as_llm(legacy_result.get("llm"))
    if legacy_result.get("llm") is not None and llm_block is None:
        add_warning(
            WarningCode.LLM_UNAVAILABLE,
            "advisory LLM output was invalid and ignored",
        )
    elif llm_block is not None and llm_block.status != "ok":
        add_warning(
            WarningCode.LLM_UNAVAILABLE,
            f"advisory LLM {llm_block.status}; numeric result unchanged",
        )

    try:
        duration_value = max(0, int(duration_ms))
    except (TypeError, ValueError, OverflowError):
        duration_value = 0
    meta = ForecastMeta(
        engineVersion=_safe_str(signalo.__version__, 32, "unknown"),
        createdAt=created_at or datetime.now(timezone.utc),
        market=request.market,
        symbol=request.symbol,
        timeframe=request.timeframe,
        session=request.session,
        analysis=list(request.analysis),
        methods=list(request.method),
        dataSource=data_source,
        candlesRequested=request.candles,
        candlesUsed=min(row_count, 5000),
        durationMs=duration_value,
    )

    result = ForecastResult(
        schemaVersion="forecast.v1",
        meta=meta,
        price=PriceInfo(
            current=current,
            target=target,
            changePct=change_pct,
        ),
        series=series,
        indicatorsLatest=indicators_latest,
        levels=levels,
        signal=signal,
        risk=risk,
        models=models,
        qualityGate=quality_gate,
        warnings=list(warnings_by_code.values()),
        llm=llm_block,
    )

    payload = to_payload(result)
    if len(payload.encode("utf-8")) > int(max_bytes):
        raise ResultTooLargeError("result exceeds maximum serialized size")
    return result
