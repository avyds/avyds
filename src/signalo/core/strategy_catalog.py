"""Canonical runnable-strategy catalog.

The catalog is the single source of truth for strategy ids, supported
timeframes, chart profiles and engine presets.  Both the legacy personal
runner and the SaaS worker read it; adding a strategy must not require edits in
multiple hard-coded dictionaries.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from signalo.paths import STRATEGY_CATALOG_JSON

CATALOG_JSON = STRATEGY_CATALOG_JSON

_REQUIRED_FIELDS = {
    "id",
    "name",
    "family",
    "engine",
    "preset",
    "timeframes",
    "default_timeframe",
    "chart_profile",
    "description",
    "enabled",
}
_ENGINES = {"technicalview", "candlepattern", "scalp", "alirezastrategy"}
_PRESETS = {
    "technicalview": {"full", "simple"},
    "candlepattern": {"full", "fast"},
    "scalp": {"strict", "relaxed"},
    "alirezastrategy": {"body", "shadow", "relaxed"},
}


def _catalog_path(path: str | Path | None = None) -> Path:
    return Path(path) if path is not None else CATALOG_JSON


def load_strategy_catalog(path: str | Path | None = None) -> list[dict[str, Any]]:
    raw = json.loads(_catalog_path(path).read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError("strategy catalog must be a JSON array")
    catalog = [dict(item) for item in raw if isinstance(item, dict)]
    validate_strategy_catalog(catalog)
    return catalog


def validate_strategy_catalog(catalog: list[dict[str, Any]]) -> None:
    seen: set[str] = set()
    for item in catalog:
        missing = _REQUIRED_FIELDS - set(item)
        if missing:
            raise ValueError(f"strategy catalog entry missing fields: {sorted(missing)}")
        strategy_id = str(item["id"]).strip()
        if not strategy_id or strategy_id in seen:
            raise ValueError(f"duplicate or empty strategy id: {strategy_id!r}")
        seen.add(strategy_id)
        engine = str(item["engine"])
        if engine not in _ENGINES:
            raise ValueError(f"strategy {strategy_id}: unknown engine {engine!r}")
        preset = str(item["preset"])
        if preset not in _PRESETS[engine]:
            raise ValueError(
                f"strategy {strategy_id}: preset {preset!r} is not valid for {engine}"
            )
        timeframes = item["timeframes"]
        if (
            not isinstance(timeframes, list)
            or not timeframes
            or any(not isinstance(value, str) or not value for value in timeframes)
        ):
            raise ValueError(f"strategy {strategy_id}: invalid timeframes")
        if item["default_timeframe"] not in timeframes:
            raise ValueError(
                f"strategy {strategy_id}: default_timeframe must be one of timeframes"
            )
        if not isinstance(item["enabled"], bool):
            raise ValueError(f"strategy {strategy_id}: enabled must be boolean")


def enabled_strategies(path: str | Path | None = None) -> list[dict[str, Any]]:
    return [item for item in load_strategy_catalog(path) if item["enabled"]]


def strategy_map(path: str | Path | None = None) -> dict[str, dict[str, Any]]:
    return {str(item["id"]): item for item in enabled_strategies(path)}


def get_strategy(strategy_id: str, path: str | Path | None = None) -> dict[str, Any]:
    item = strategy_map(path).get(strategy_id)
    if item is None:
        raise ValueError(f"UNKNOWN_STRATEGY:{strategy_id}")
    return item


def model_timeframes(path: str | Path | None = None) -> dict[str, tuple[str, ...]]:
    return {
        str(item["id"]): tuple(str(value) for value in item["timeframes"])
        for item in enabled_strategies(path)
    }


def catalog_for_client(path: str | Path | None = None) -> list[dict[str, Any]]:
    """Return the public camelCase catalog used by the API and web client."""
    result: list[dict[str, Any]] = []
    for item in enabled_strategies(path):
        result.append(
            {
                "id": item["id"],
                "name": item["name"],
                "family": item["family"],
                "description": item["description"],
                "timeframes": list(item["timeframes"]),
                "defaultTimeframe": item["default_timeframe"],
                "chartProfile": item["chart_profile"],
                "useMl": bool(item.get("use_ml", False)),
            }
        )
    return result
