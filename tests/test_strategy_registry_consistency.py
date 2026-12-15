"""Guard against drift between the backtest registry and the research library."""
from __future__ import annotations

import json

from signalo.paths import CONFIG_DIR


def _load(name: str) -> list[dict]:
    return json.loads((CONFIG_DIR / name).read_text(encoding="utf-8"))


def test_strategy_library_matches_registry() -> None:
    registry = _load("strategy_registry.json")
    library = _load("strategy_library.json")
    assert [item["strategy_id"] for item in registry] == [
        item["strategy_id"] for item in library
    ]
    for registry_item, library_item in zip(registry, library, strict=True):
        for key, value in registry_item.items():
            assert library_item.get(key) == value, (
                f"{registry_item['strategy_id']}.{key} drifted between registry and library"
            )
        assert isinstance(library_item.get("validation_history"), list)
