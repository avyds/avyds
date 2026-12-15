"""Safe lookup for generated PNG charts under a run's output directory."""
from __future__ import annotations

from pathlib import Path

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def resolve_png_chart(chart_path: str | Path | None, allowed_root: str | Path | None) -> Path | None:
    """Return a real PNG path only when it is inside ``allowed_root``.

    Relative chart paths are tried relative to the run root first, then the
    current working directory for legacy modules that return CWD-relative paths.
    Resolution follows symlinks before containment is checked.
    """
    if not chart_path or not allowed_root:
        return None
    try:
        root = Path(allowed_root).expanduser().resolve(strict=True)
        if not root.is_dir():
            return None
    except (OSError, RuntimeError, ValueError):
        return None

    raw = Path(chart_path).expanduser()
    candidates = [raw] if raw.is_absolute() else [root / raw, Path.cwd() / raw]
    for candidate in candidates:
        try:
            resolved = candidate.resolve(strict=True)
            if not resolved.is_file() or resolved.suffix.lower() != ".png":
                continue
            if not resolved.is_relative_to(root):
                continue
            with resolved.open("rb") as handle:
                if handle.read(len(_PNG_SIGNATURE)) != _PNG_SIGNATURE:
                    continue
            return resolved
        except (OSError, RuntimeError, ValueError):
            continue
    return None
