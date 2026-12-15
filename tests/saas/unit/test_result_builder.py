"""Tests for mapping legacy forecast data to ForecastResult v1."""

from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

from signalo.forecast_core import ForecastParams, compute_forecast, load_candles
from signalo.paths import SAMPLE_CRYPTO_CSV
from signalo.saas.contracts import ForecastRequest, ForecastResult, to_payload
from signalo.saas.result_builder import (
    ResultTooLargeError,
    build_forecast_result,
)

CONTRACT_DIR = Path(__file__).resolve().parents[3] / "contracts" / "v1"
FIXED_CREATED_AT = datetime(2026, 11, 12, 12, 0, tzinfo=timezone.utc)


def _request(candles: int) -> ForecastRequest:
    return ForecastRequest(
        market="crypto",
        symbol="BTCUSDT",
        timeframe="4h",
        analysis=["technical"],
        method=["ml"],
        candles=candles,
        session="utc",
    )


def _compute(candles: int, data_source: str = "fixture"):
    params = ForecastParams(
        candles=candles,
        analysis=("technical",),
        method=("ml",),
        news_mode="off",
    )
    df, source = load_candles(params, fixture_csv=SAMPLE_CRYPTO_CSV)
    legacy = compute_forecast(
        df,
        params,
        data_source=data_source if data_source != "fixture" else source,
        run_id="builder-run",
    )
    return legacy, df


def _build(
    candles: int = 300,
    *,
    data_source: str = "fixture",
    series_limit: int = 300,
    max_bytes: int = 512 * 1024,
):
    legacy, df = _compute(candles, data_source=data_source)
    built = build_forecast_result(
        legacy,
        df,
        _request(candles),
        duration_ms=1234,
        created_at=FIXED_CREATED_AT,
        series_limit=series_limit,
        max_bytes=max_bytes,
    )
    return built, legacy, df


def _is_datetime(value: object) -> bool:
    if not isinstance(value, str):
        return True
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    return True


def _format_checker() -> FormatChecker:
    checker = FormatChecker()
    checker.checkers["date-time"] = (_is_datetime, ())
    return checker


def _schema_registry() -> Registry:
    registry = Registry()
    for path in sorted(CONTRACT_DIR.glob("*.schema.json")):
        schema = json.loads(path.read_text(encoding="utf-8"))
        resource = Resource.from_contents(schema, default_specification=DRAFT202012)
        registry = registry.with_resource(path.as_uri(), resource)
        schema_id = schema.get("$id")
        if isinstance(schema_id, str):
            registry = registry.with_resource(schema_id, resource)
    return registry


def _schema_errors(payload: dict) -> list:
    schema = json.loads(
        (CONTRACT_DIR / "forecast-result.schema.json").read_text(
            encoding="utf-8"
        )
    )
    validator = Draft202012Validator(
        schema,
        registry=_schema_registry(),
        format_checker=_format_checker(),
    )
    return list(validator.iter_errors(payload))


def _assert_finite_tree(value) -> None:
    if isinstance(value, float):
        assert math.isfinite(value), value
    elif isinstance(value, dict):
        for item in value.values():
            _assert_finite_tree(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            _assert_finite_tree(item)


def _contains_key(value, forbidden: str) -> bool:
    if isinstance(value, dict):
        if forbidden in value:
            return True
        return any(_contains_key(item, forbidden) for item in value.values())
    if isinstance(value, list):
        return any(_contains_key(item, forbidden) for item in value)
    return False


def test_build_is_schema_valid_and_roundtrips() -> None:
    built, _, _ = _build(candles=300)

    payload_text = to_payload(built)
    payload = json.loads(payload_text)
    errors = _schema_errors(payload)
    assert not errors, [
        f"{list(error.absolute_path)}: {error.message}" for error in errors
    ]

    reparsed = ForecastResult.model_validate(payload)
    assert reparsed == built

    assert len(built.series.candles) <= 300
    assert len(built.series.indicators.ema12) <= 300
    assert len(built.series.indicators.ema26) <= 300
    assert len(built.series.indicators.bbUpper) <= 300
    assert len(built.series.indicators.bbLower) <= 300
    assert built.series.truncated is False
    assert built.meta.candlesRequested == 300
    assert built.meta.candlesUsed == 300
    assert built.meta.dataSource == "fixture"
    assert built.meta.createdAt == FIXED_CREATED_AT

    _assert_finite_tree(payload)
    assert "NaN" not in payload_text
    assert "Infinity" not in payload_text
    assert not _contains_key(payload, "features")
    assert not _contains_key(payload, "similar_patterns")


def test_series_truncation_with_500_candles() -> None:
    built, _, _ = _build(candles=500, series_limit=300)

    assert built.series.truncated is True
    assert len(built.series.candles) == 300
    assert len(built.series.indicators.ema12) <= 300
    codes = {warning.code for warning in built.warnings}
    assert "SERIES_TRUNCATED" in {code.value for code in codes}


def test_news_off_and_unknown_source_warnings() -> None:
    built, _, _ = _build(candles=300, data_source="unknown")

    codes = {warning.code.value for warning in built.warnings}
    assert "NEWS_OFFLINE" in codes
    assert "DATA_SOURCE_UNKNOWN" in codes


def test_model_error_adds_warning_and_item_error() -> None:
    _, legacy, df = _build(candles=300)
    legacy = dict(legacy)
    legacy["models"] = {
        **legacy["models"],
        "ml_fundamental": {"error": "boom", "passed": False},
    }
    legacy["rejected_models"] = [
        *legacy.get("rejected_models", []),
        "ml_fundamental",
    ]

    built = build_forecast_result(
        legacy,
        df,
        _request(300),
        duration_ms=1,
        created_at=FIXED_CREATED_AT,
    )

    codes = {warning.code.value for warning in built.warnings}
    assert "MODEL_ERROR" in codes
    broken = next(
        item for item in built.models.items if item.name == "ml_fundamental"
    )
    assert broken.error == "boom"
    assert broken.prediction is None
    assert broken.metrics is None
    assert broken.included is False


def test_leverage_dataset_missing_warning() -> None:
    _, legacy, df = _build(candles=300)
    legacy = dict(legacy)
    legacy["leverage_analysis"] = {
        **legacy["leverage_analysis"],
        "training_metrics": {},
    }

    built = build_forecast_result(
        legacy,
        df,
        _request(300),
        duration_ms=1,
        created_at=FIXED_CREATED_AT,
    )

    codes = {warning.code.value for warning in built.warnings}
    assert "LEVERAGE_DATASET_MISSING" in codes


def test_size_cap_raises_result_too_large() -> None:
    with pytest.raises(ResultTooLargeError) as exc_info:
        _build(candles=300, max_bytes=1)

    assert exc_info.value.code == "RESULT_TOO_LARGE"


def test_non_finite_legacy_values_are_sanitized() -> None:
    _, legacy, df = _build(candles=300)
    legacy = dict(legacy)
    legacy["current_price"] = float("nan")
    legacy["target_price"] = float("inf")
    legacy["risk"] = {
        **legacy["risk"],
        "entry": float("nan"),
        "stop_loss": float("inf"),
        "confidence_pct": 999,
        "risk_reward": -5,
    }
    legacy["models"] = {
        **legacy["models"],
        "ml_technical": {
            **legacy["models"]["ml_technical"],
            "prediction": float("inf"),
        },
    }

    built = build_forecast_result(
        legacy,
        df,
        _request(300),
        duration_ms=1,
        created_at=FIXED_CREATED_AT,
    )

    payload = json.loads(to_payload(built))
    assert not _schema_errors(payload)
    _assert_finite_tree(payload)
    assert built.signal.confidencePct == 100
    assert built.signal.riskReward == 0
    assert built.models.items[0].prediction is None
    assert built.models.items[0].direction.value == "flat"
