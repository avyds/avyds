"""Round-trip tests for every valid v1 contract fixture."""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, FormatChecker
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

from signalo.saas import contracts

CONTRACT_DIR = Path(__file__).resolve().parents[3] / "contracts" / "v1"
FIXTURES_DIR = CONTRACT_DIR / "fixtures"

PARSER_BY_PREFIX = {
    "forecast-request": contracts.parse_request,
    "job-message": contracts.parse_job,
    "result-envelope": contracts.parse_result,
    "forecast-result": contracts.parse_forecast_result,
    "api-error": contracts.parse_api_error,
    "dlq-entry": contracts.parse_dlq,
}
SCHEMA_BY_PREFIX = {
    "forecast-request": "forecast-request.schema.json",
    "job-message": "job-message.schema.json",
    "result-envelope": "result-envelope.schema.json",
    "forecast-result": "forecast-result.schema.json",
    "api-error": "api-error.schema.json",
    "dlq-entry": "dlq-entry.schema.json",
}


def _infer(path: Path, mapping):
    for prefix in sorted(mapping, key=len, reverse=True):
        if path.name.startswith(prefix + "."):
            return prefix, mapping[prefix]
    raise AssertionError(f"cannot infer contract type for fixture: {path.name}")


def _valid_fixture_paths() -> list[Path]:
    return sorted(FIXTURES_DIR.glob("*.json"))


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
        registry = registry.with_resource(path.resolve().as_uri(), resource)
        schema_id = schema.get("$id")
        if isinstance(schema_id, str):
            registry = registry.with_resource(schema_id, resource)
    return registry


@pytest.mark.parametrize(
    "fixture_path",
    _valid_fixture_paths(),
    ids=lambda path: path.name,
)
def test_valid_fixture_roundtrips_and_matches_schema(fixture_path: Path) -> None:
    _, parser = _infer(fixture_path, PARSER_BY_PREFIX)
    _, schema_name = _infer(fixture_path, SCHEMA_BY_PREFIX)

    raw = fixture_path.read_text(encoding="utf-8")
    model = parser(raw)

    serialized = contracts.to_payload(model)
    payload = json.loads(serialized)

    # Compact output: re-dumping with the same separators must be identical.
    assert serialized == json.dumps(
        payload,
        separators=(",", ":"),
        ensure_ascii=False,
    )

    reparsed = parser(serialized)
    assert reparsed == model

    schema = json.loads((CONTRACT_DIR / schema_name).read_text(encoding="utf-8"))
    validator = Draft202012Validator(
        schema,
        registry=_schema_registry(),
        format_checker=_format_checker(),
    )
    errors = list(validator.iter_errors(payload))
    assert not errors, [
        f"{'/'.join(str(part) for part in error.absolute_path) or '<root>'}: "
        f"{error.message}"
        for error in errors
    ]


@pytest.mark.parametrize(
    "fixture_path",
    _valid_fixture_paths(),
    ids=lambda path: path.name,
)
def test_valid_fixture_accepts_str_bytes_and_dict(fixture_path: Path) -> None:
    _, parser = _infer(fixture_path, PARSER_BY_PREFIX)

    raw = fixture_path.read_text(encoding="utf-8")
    decoded = json.loads(raw)

    from_text = parser(raw)
    from_bytes = parser(raw.encode("utf-8"))
    from_dict = parser(decoded)

    assert from_text == from_bytes == from_dict


def test_result_envelope_accepts_all_valid_status_shapes() -> None:
    fixtures = FIXTURES_DIR
    result = json.loads(
        (fixtures / "forecast-result.valid.json").read_text(encoding="utf-8")
    )
    error = {
        "code": "DATA_UNAVAILABLE",
        "message": "market data source unavailable",
        "retryable": True,
    }

    base = {
        "schemaVersion": "result.v1",
        "jobId": "job-fixture-1",
        "attempt": 0,
        "producedAt": "2026-11-12T12:00:00Z",
        "durationMs": 0,
    }

    ok = contracts.parse_result({**base, "status": "OK", "result": result})
    assert ok.status is contracts.ResultStatus.OK
    assert ok.result is not None
    assert ok.error is None

    failed = contracts.parse_result({**base, "status": "ERROR", "error": error})
    assert failed.status is contracts.ResultStatus.ERROR
    assert failed.error is not None
    assert failed.result is None

    running = contracts.parse_result({**base, "status": "RUNNING"})
    assert running.status is contracts.ResultStatus.RUNNING
    assert running.result is None
    assert running.error is None
