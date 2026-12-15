"""CandlePattern module; project integrations are loaded only when invoked."""
from .pattern_registry import PATTERN_CATALOG


def run_candlepattern(*args, **kwargs):
    from .pipeline import run_candlepattern as _run
    return _run(*args, **kwargs)


__all__ = ["run_candlepattern", "PATTERN_CATALOG"]
