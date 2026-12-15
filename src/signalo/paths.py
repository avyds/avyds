"""Shared repository path constants (single source of truth for data/config locations)."""
from __future__ import annotations

from pathlib import Path
from typing import Iterable

REPO_ROOT = Path(__file__).resolve().parents[2]
SRC_DIR = REPO_ROOT / "src"
DATA_DIR = REPO_ROOT / "data"
CONFIG_DIR = REPO_ROOT / "config"
DOCS_DIR = REPO_ROOT / "docs"

SAMPLE_CRYPTO_CSV = DATA_DIR / "samples" / "crypto_data.csv"
LEVERAGE_DATASET_CSV = DATA_DIR / "leverage_dataset.csv"
REGISTRY_JSON = CONFIG_DIR / "strategy_registry.json"
STRATEGY_CATALOG_JSON = CONFIG_DIR / "strategy_catalog.json"
OUTPUTS_DIR = DATA_DIR / "outputs"
SAMPLES_DIR = DATA_DIR / "samples"


class PathContainmentError(ValueError):
    """A client-supplied path escaped its allowed root(s).

    Subclasses ``ValueError`` so existing API handlers that map
    ``ValueError`` to HTTP 422 keep working; API boundaries should
    translate it to 422 explicitly.
    """


def resolve_under(base: str | Path | Iterable[str | Path], raw: str | Path | None, *, require_file: bool = False) -> Path:
    """Resolve ``raw`` (symlinks followed) and require it under ``base``.

    ``base`` may be a single root or an iterable of roots; the resolved
    path must be inside at least one of them (the root itself counts as
    inside). Relative paths are interpreted against the current working
    directory, then fully resolved, so ``..`` segments and symlinks
    pointing outside are rejected with :class:`PathContainmentError`.
    Non-existent paths under an allowed root resolve fine (for writes);
    pass ``require_file=True`` for read paths that must exist.
    Empty/missing ``raw`` is rejected — callers apply their defaults first.
    """
    if raw is None or not str(raw).strip():
        raise PathContainmentError("path must not be empty")
    candidate = Path(str(raw)).expanduser()
    if not candidate.is_absolute():
        candidate = Path.cwd() / candidate
    resolved = candidate.resolve(strict=False)
    roots_raw = [base] if isinstance(base, (str, Path)) else list(base)
    roots = [Path(root).expanduser().resolve(strict=False) for root in roots_raw]
    if not roots or not any(resolved.is_relative_to(root) for root in roots):
        raise PathContainmentError(f"path is outside the allowed directory: {raw!r}")
    if require_file and not resolved.is_file():
        raise PathContainmentError(f"file not found under the allowed directory: {raw!r}")
    return resolved


def read_roots() -> tuple[Path, Path]:
    """Roots client-supplied *read* paths may live under (samples + outputs)."""
    return (SAMPLES_DIR, OUTPUTS_DIR)


def resolve_read_path(raw: str | Path | None) -> Path:
    """Contained read path: existing file under ``data/samples`` or ``OUTPUTS_DIR``."""
    return resolve_under(read_roots(), raw, require_file=True)


def resolve_write_path(raw: str | Path | None) -> Path:
    """Contained write path: under ``OUTPUTS_DIR`` (need not exist yet)."""
    return resolve_under(OUTPUTS_DIR, raw)


def default_output_dir(app_name: str) -> Path:
    """Per-app default output root: ``OUTPUTS_DIR/<app_name>``."""
    return OUTPUTS_DIR / app_name
