"""Rejection tests for invalid v1 payloads and unsafe boundary cases."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from pydantic import BaseModel

from signalo.saas import contracts

CONTRACT_DIR = Path(__file__).resolve().parents[3] / "contracts" / "v1"
FIXTURES_DIR = CONTRACT_DIR / "fixtures"
INVALID_DIR = CONTRACT_DIR / "invalid"

PARSER_BY_PREFIX = {
    "forecast-request": contracts.parse_request,
    "job-message": contracts.parse_job,
    "result-envelope": contracts.parse_result,
    "forecast-result": contracts.parse_forecast_result,
    "api-error": contracts.parse_api_error,
    "dlq-entry": contracts.parse_dlq,
}


def _infer(path: Path, mapping):
    for prefix in sorted(mapping, key=len, reverse=True):
        if path.name.startswith(prefix + "."):
            return prefix, mapping[prefix]
    raise AssertionError(f"cannot infer contract type for fixture: {path.name}")


def _invalid_fixture_paths() -> list[Path]:
    return sorted(INVALID_DIR.glob("*.json"))


def _valid_payload(name: str) -> dict:
    return json.loads((FIXTURES_DIR / name).read_text(encoding="utf-8"))


def _request_payload() -> dict:
    return _valid_payload("forecast-request.valid.json")


def _envelope(status: str, *, result=None, error=None) -> dict:
    payload = {
        "schemaVersion": "result.v1",
        "jobId": "job-fixture-1",
        "status": status,
        "attempt": 0,
        "producedAt": "2026-11-12T12:00:00Z",
        "durationMs": 0,
    }
    if result is not None:
        payload["result"] = result
    if error is not None:
        payload["error"] = error
    return payload


@pytest.mark.parametrize(
    "fixture_path",
    _invalid_fixture_paths(),
    ids=lambda path: path.name,
)
def test_every_invalid_fixture_is_rejected(fixture_path: Path) -> None:
    _, parser = _infer(fixture_path, PARSER_BY_PREFIX)

    with pytest.raises(contracts.ContractError) as exc_info:
        parser(fixture_path.read_text(encoding="utf-8"))

    assert exc_info.value.code == "CONTRACT_ERROR"


@pytest.mark.parametrize(
    "field,value",
    [
        ("raw_csv", "BTCUSDT,100000,100500,99500,100200,12.5"),
        ("output_dir", "/tmp/forecast-output"),
        ("futures", {"enabled": True}),
        ("leverage", 3),
        ("unexpected", True),
    ],
    ids=["raw_csv", "output_dir", "futures", "leverage", "unknown"],
)
def test_forbidden_request_fields_are_rejected(field: str, value) -> None:
    payload = _request_payload()
    payload[field] = value

    with pytest.raises(contracts.ContractError):
        contracts.parse_request(payload)


def test_job_message_schema_version_is_required() -> None:
    payload = _valid_payload("job-message.valid.json")
    del payload["schemaVersion"]

    with pytest.raises(contracts.ContractError):
        contracts.parse_job(payload)


def test_job_message_rejects_wrong_schema_version() -> None:
    payload = _valid_payload("job-message.valid.json")
    payload["schemaVersion"] = "job.v2"

    with pytest.raises(contracts.ContractError):
        contracts.parse_job(payload)


def test_result_envelope_rejects_inconsistent_status_shapes() -> None:
    result = _valid_payload("forecast-result.valid.json")
    error = {
        "code": "INTERNAL",
        "message": "unexpected failure",
        "retryable": True,
    }

    invalid_payloads = [
        _envelope("OK"),
        _envelope("OK", result=result, error=error),
        _envelope("ERROR"),
        _envelope("ERROR", result=result, error=error),
        _envelope("RUNNING", result=result),
        _envelope("RUNNING", error=error),
    ]

    for payload in invalid_payloads:
        with pytest.raises(contracts.ContractError):
            contracts.parse_result(payload)


@pytest.mark.parametrize(
    "value",
    [float("nan"), float("inf"), float("-inf")],
    ids=["nan", "inf", "-inf"],
)
def test_non_finite_number_in_dict_is_rejected(value: float) -> None:
    payload = _request_payload()
    payload["candles"] = value

    with pytest.raises(contracts.ContractError):
        contracts.parse_request(payload)


@pytest.mark.parametrize("literal", ["NaN", "Infinity", "-Infinity", "1e9999"])
def test_non_finite_json_literal_is_rejected(literal: str) -> None:
    payload = _request_payload()
    text = json.dumps(payload, separators=(",", ":"))
    text = text.replace('"candles":500', f'"candles":{literal}')
    assert f'"candles":{literal}' in text

    with pytest.raises(contracts.ContractError):
        contracts.parse_request(text)


def test_invalid_utf8_bytes_are_rejected() -> None:
    with pytest.raises(contracts.ContractError):
        contracts.parse_request(b"\xff\xfe\x00")


@pytest.mark.parametrize("payload", [None, 42, [1, 2], object()], ids=lambda v: type(v).__name__)
def test_unsupported_payload_types_are_rejected(payload) -> None:
    with pytest.raises(contracts.ContractError):
        contracts.parse_request(payload)


def test_request_analysis_must_be_unique() -> None:
    payload = _request_payload()
    payload["analysis"] = ["technical", "technical"]

    with pytest.raises(contracts.ContractError):
        contracts.parse_request(payload)


def test_request_method_must_be_unique() -> None:
    payload = _request_payload()
    payload["method"] = ["ml", "ml"]

    with pytest.raises(contracts.ContractError):
        contracts.parse_request(payload)


def test_forecast_meta_analysis_must_be_unique() -> None:
    payload = _valid_payload("forecast-result.valid.json")
    payload["meta"]["analysis"] = ["technical", "technical"]

    with pytest.raises(contracts.ContractError):
        contracts.parse_forecast_result(payload)


def test_model_names_must_be_unique() -> None:
    payload = _valid_payload("forecast-result.valid.json")
    payload["models"]["accepted"] = ["ml_technical", "ml_technical"]

    with pytest.raises(contracts.ContractError):
        contracts.parse_forecast_result(payload)


@pytest.mark.parametrize("candles", [99, 5001])
def test_candles_must_stay_within_bounds(candles: int) -> None:
    payload = _request_payload()
    payload["candles"] = candles

    with pytest.raises(contracts.ContractError):
        contracts.parse_request(payload)


def test_signal_confidence_must_stay_within_bounds() -> None:
    payload = _valid_payload("forecast-result.valid.json")
    payload["signal"]["confidencePct"] = 100.1

    with pytest.raises(contracts.ContractError):
        contracts.parse_forecast_result(payload)


@pytest.mark.parametrize("leverage", [0.5, 5.5])
def test_signal_leverage_must_stay_within_bounds(leverage: float) -> None:
    payload = _valid_payload("forecast-result.valid.json")
    payload["signal"]["suggestedLeverage"] = leverage

    with pytest.raises(contracts.ContractError):
        contracts.parse_forecast_result(payload)


def test_contract_error_does_not_echo_invalid_payload() -> None:
    payload = _request_payload()
    payload["symbol"] = "SECRET_SYMBOL"
    payload["unexpected"] = "SECRET_FIELD"

    with pytest.raises(contracts.ContractError) as exc_info:
        contracts.parse_request(payload)

    message = str(exc_info.value)
    assert "SECRET_SYMBOL" not in message
    assert "SECRET_FIELD" not in message


def test_contract_error_does_not_echo_invalid_json() -> None:
    with pytest.raises(contracts.ContractError) as exc_info:
        contracts.parse_request('{"secret": "SECRET_VALUE"')

    assert "SECRET_VALUE" not in str(exc_info.value)


class _NaNModel(BaseModel):
    value: float


def test_to_payload_rejects_non_finite_values() -> None:
    with pytest.raises(contracts.ContractError):
        contracts.to_payload(_NaNModel(value=float("nan")))


def test_to_payload_requires_a_pydantic_model() -> None:
    with pytest.raises(contracts.ContractError):
        contracts.to_payload({"value": 1})
