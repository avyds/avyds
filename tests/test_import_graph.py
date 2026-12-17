"""Import-graph guard for verified-dead legacy modules (issue #48).

The modules below were deleted after an AST import graph over ``src/``,
``tests/`` and ``scripts/`` (plus dynamic-string, registry, entry-point and
docs checks) found zero importers. ``news_engine`` was dead transitively: its
only importer was ``news_intelligence``.

This test fails if one of them is re-added as a file or referenced again from
source code (static import, relative import or a dynamic-import string), so an
unimported legacy module cannot silently come back.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parents[1] / "src"

# Verified dead in issue #48 (16 intelligence modules + news_engine
# transitively + core/strategy_research).
DELETED_MODULES = frozenset(
    {
        "signalo.core.strategy_research",
        "signalo.intelligence.adapters",
        "signalo.intelligence.backtest_engine",
        "signalo.intelligence.drift_detector",
        "signalo.intelligence.execution_planner",
        "signalo.intelligence.feature_registry",
        "signalo.intelligence.leakage_detector",
        "signalo.intelligence.market_microstructure",
        "signalo.intelligence.model_registry",
        "signalo.intelligence.news_engine",
        "signalo.intelligence.news_intelligence",
        "signalo.intelligence.paper_trading",
        "signalo.intelligence.performance",
        "signalo.intelligence.portfolio_risk",
        "signalo.intelligence.risk_engine",
        "signalo.intelligence.signal_lifecycle",
        "signalo.intelligence.stress_testing",
        "signalo.intelligence.validation_engine",
    }
)


def _module_name(path: Path) -> str:
    rel = path.relative_to(SRC).with_suffix("")
    parts = list(rel.parts)
    if parts and parts[-1] == "__init__":
        parts.pop()
    return ".".join(parts)


def _source_files():
    for path in sorted(SRC.rglob("*.py")):
        if "__pycache__" not in path.parts:
            yield path


def _import_targets(tree: ast.AST, module_name: str):
    """Yield every module name referenced by import statements."""
    package = module_name.rpartition(".")[0]
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                base = package.split(".") if package else []
                up = node.level - 1
                if up:
                    base = base[:-up] if up <= len(base) else []
                root = ".".join([*base, node.module]) if node.module else ".".join(base)
                if node.module is None:
                    for alias in node.names:
                        yield f"{root}.{alias.name}" if root else alias.name
                else:
                    yield root
            elif node.module:
                yield node.module
                for alias in node.names:
                    if alias.name != "*":
                        yield f"{node.module}.{alias.name}"


def _string_literals(tree: ast.AST):
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            yield node.value


def _matches_deleted(name: str) -> bool:
    return any(name == dead or name.startswith(dead + ".") for dead in DELETED_MODULES)


def _importers() -> dict[str, set[str]]:
    """Map every src module to the set of src modules importing it."""
    modules = {_module_name(path): path for path in _source_files()}
    importers: dict[str, set[str]] = {module: set() for module in modules}
    for module, path in modules.items():
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for target in _import_targets(tree, module):
            for candidate in modules:
                if target == candidate or target.startswith(candidate + "."):
                    importers[candidate].add(module)
    return importers


@pytest.mark.parametrize("module", sorted(DELETED_MODULES))
def test_deleted_module_file_stays_deleted(module: str) -> None:
    base = SRC.joinpath(*module.split("."))
    assert not base.with_suffix(".py").exists(), f"{module} was verified dead and must stay deleted"
    assert not (base / "__init__.py").exists(), f"{module} was verified dead and must stay deleted"


def test_deleted_modules_are_not_referenced_from_source() -> None:
    offenders: list[str] = []
    for path in _source_files():
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        rel = path.relative_to(SRC.parent)
        for target in _import_targets(tree, _module_name(path)):
            if _matches_deleted(target):
                offenders.append(f"{rel}: import {target}")
        for literal in _string_literals(tree):
            if _matches_deleted(literal):
                offenders.append(f"{rel}: string {literal!r}")
    assert not offenders, "deleted modules referenced again:\n" + "\n".join(sorted(offenders))


def test_deleted_modules_are_not_zero_importer_modules() -> None:
    """No module from the verified-dead list may reappear as an unimported module."""
    zero_importer = {module for module, importers in _importers().items() if not importers}
    resurrected = sorted(zero_importer & DELETED_MODULES)
    assert not resurrected, f"verified-dead modules reappeared without importers: {resurrected}"
