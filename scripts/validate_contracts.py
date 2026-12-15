#!/usr/bin/env python3
"""Validate the Signalо v1 wire contracts and their fixtures.

The validator is intentionally offline. Every relative ``$ref`` is resolved
from the local ``contracts/v1`` directory through an in-memory registry;
unresolved references fail instead of touching the network.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator, FormatChecker
from jsonschema.exceptions import SchemaError
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

REPO_ROOT = Path(__file__).resolve().parents[1]
CONTRACT_DIR = REPO_ROOT / "contracts" / "v1"
VALID_DIR = CONTRACT_DIR / "fixtures"
INVALID_DIR = CONTRACT_DIR / "invalid"

SCHEMA_BY_PREFIX = {
    "forecast-request": "forecast-request.schema.json",
    "job-message": "job-message.schema.json",
    "result-envelope": "result-envelope.schema.json",
    "forecast-result": "forecast-result.schema.json",
    "api-error": "api-error.schema.json",
    "dlq-entry": "dlq-entry.schema.json",
}

DATETIME_RE = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$"
)


class NonFiniteJSONError(ValueError):
    """Raised when a fixture contains NaN or Infinity instead of valid JSON."""


def reject_non_finite(value: str) -> None:
    raise NonFiniteJSONError(f"non-finite JSON number is not allowed: {value}")


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle, parse_constant=reject_non_finite)


def is_rfc3339_datetime(value: object) -> bool:
    if not isinstance(value, str):
        return True
    if DATETIME_RE.fullmatch(value) is None:
        return False
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    try:
        datetime.fromisoformat(normalized)
    except ValueError:
        return False
    return True


def build_format_checker() -> FormatChecker:
    checker = FormatChecker()
    # jsonschema only enables date-time when its optional RFC3339 dependency is
    # installed. Keep the contract self-contained for this repository.
    checker.checkers["date-time"] = (is_rfc3339_datetime, ())
    return checker


def infer_schema_name(fixture: Path) -> str:
    for prefix in sorted(SCHEMA_BY_PREFIX, key=len, reverse=True):
        if fixture.name.startswith(prefix + "."):
            return SCHEMA_BY_PREFIX[prefix]
    raise KeyError(f"cannot infer schema for fixture: {fixture.name}")


def first_error_location(error: Any) -> str:
    parts = [str(part) for part in error.absolute_path]
    return "/".join(parts) if parts else "<root>"


def short_message(message: str, limit: int = 240) -> str:
    if len(message) <= limit:
        return message
    return message[:limit] + "..."


def main() -> int:
    schema_paths = sorted(CONTRACT_DIR.glob("*.schema.json"))
    if not schema_paths:
        print(f"FAIL no schemas found in {CONTRACT_DIR}")
        return 1

    schemas: dict[str, dict[str, Any]] = {}
    registry = Registry()

    for path in schema_paths:
        try:
            schema = load_json(path)
        except (OSError, json.JSONDecodeError, NonFiniteJSONError) as exc:
            print(f"FAIL schema parse {path.name}: {exc}")
            return 1
        try:
            Draft202012Validator.check_schema(schema)
        except SchemaError as exc:
            print(f"FAIL schema {path.name}: {exc.message}")
            return 1

        schemas[path.name] = schema
        resource = Resource.from_contents(schema, default_specification=DRAFT202012)
        registry = registry.with_resource(path.resolve().as_uri(), resource)
        schema_id = schema.get("$id")
        if isinstance(schema_id, str):
            registry = registry.with_resource(schema_id, resource)
        print(f"OK   schema {path.name}")

    expected_schemas = set(SCHEMA_BY_PREFIX.values())
    if set(schemas) != expected_schemas:
        missing = sorted(expected_schemas - set(schemas))
        extra = sorted(set(schemas) - expected_schemas)
        print(f"FAIL schema set mismatch: missing={missing}, unexpected={extra}")
        return 1

    format_checker = build_format_checker()

    def validator_for(fixture: Path) -> Draft202012Validator:
        schema_name = infer_schema_name(fixture)
        # A Registry without a retrieve callable is local-only: unresolved
        # references fail instead of making an HTTP(S) request.
        return Draft202012Validator(
            schemas[schema_name],
            registry=registry,
            format_checker=format_checker,
        )

    valid_fixtures = sorted(VALID_DIR.glob("*.json"))
    invalid_fixtures = sorted(INVALID_DIR.glob("*.json"))

    if not valid_fixtures:
        print(f"FAIL no valid fixtures found in {VALID_DIR}")
        return 1
    if not invalid_fixtures:
        print(f"FAIL no invalid fixtures found in {INVALID_DIR}")
        return 1

    valid_passed = 0
    valid_failed = 0
    invalid_rejected = 0
    invalid_accepted = 0

    print("\nValid fixtures:")
    for fixture in valid_fixtures:
        try:
            payload = load_json(fixture)
        except (OSError, json.JSONDecodeError, NonFiniteJSONError) as exc:
            valid_failed += 1
            print(f"FAIL {fixture.name}: could not parse: {exc}")
            continue

        errors = list(validator_for(fixture).iter_errors(payload))
        if errors:
            valid_failed += 1
            first = errors[0]
            print(f"FAIL {fixture.name}: {first_error_location(first)}: {short_message(first.message)}")
        else:
            valid_passed += 1
            print(f"OK   {fixture.name}")

    print("\nInvalid fixtures (expected to fail):")
    for fixture in invalid_fixtures:
        try:
            payload = load_json(fixture)
        except (OSError, json.JSONDecodeError, NonFiniteJSONError) as exc:
            invalid_rejected += 1
            print(f"OK   {fixture.name}: rejected during parse ({exc})")
            continue

        errors = list(validator_for(fixture).iter_errors(payload))
        if errors:
            invalid_rejected += 1
            first = errors[0]
            print(f"OK   {fixture.name}: rejected ({first_error_location(first)}: {short_message(first.message)})")
        else:
            invalid_accepted += 1
            print(f"FAIL {fixture.name}: was accepted but must be rejected")

    total_passed = valid_passed + invalid_rejected
    total_failed = valid_failed + invalid_accepted

    print("\nSummary:")
    print(f"  schemas checked: {len(schemas)}")
    print(f"  valid fixtures: {valid_passed} passed, {valid_failed} failed")
    print(f"  invalid fixtures: {invalid_rejected} rejected, {invalid_accepted} accepted unexpectedly")
    print(f"  TOTAL: {total_passed} passed, {total_failed} failed")

    return 0 if total_failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
