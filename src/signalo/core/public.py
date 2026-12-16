"""Helpers that keep server paths and tracebacks out of public payloads (#37)."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from signalo.paths import REPO_ROOT

# Diagnostics that must never be serialized to an API client.
_DROP_KEYS = frozenset({"traceback"})
# Path-bearing keys that are reduced to a relative/sanitized value.
_PATH_KEYS = frozenset({"output_dir"})


def public_path(value: str | Path | None, *, root: str | Path = REPO_ROOT) -> str | None:
    """Return a client-safe form of ``value``.

    Relative paths are returned unchanged; absolute paths become relative to
    ``root`` when they live under it, otherwise only the final name is kept.
    """
    if value is None:
        return None
    text = str(value)
    if not text:
        return ""
    path = Path(text).expanduser()
    if not path.is_absolute():
        return text
    try:
        resolved = path.resolve(strict=False)
        return str(resolved.relative_to(Path(root).expanduser().resolve(strict=False)))
    except (OSError, RuntimeError, ValueError):
        return path.name


def sanitize_public(value: Any, *, root: str | Path = REPO_ROOT) -> Any:
    """Recursively drop tracebacks and sanitize path-bearing fields.

    Used by the scan-job ``public()`` views so neither ``traceback`` nor an
    absolute ``output_dir`` (top-level, in ``request`` or in nested rows) can
    reach an API client or ``asdict``-derived payload.
    """
    if isinstance(value, dict):
        cleaned: dict[Any, Any] = {}
        for key, item in value.items():
            name = str(key)
            if name in _DROP_KEYS:
                continue
            if name in _PATH_KEYS:
                cleaned[key] = public_path(item, root=root)
            else:
                cleaned[key] = sanitize_public(item, root=root)
        return cleaned
    if isinstance(value, (list, tuple)):
        return [sanitize_public(item, root=root) for item in value]
    return value
