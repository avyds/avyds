"""Pytest bootstrap: make the packaged `signalo` modules importable without install."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parents[1] / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))


@pytest.fixture(autouse=True)
def _clear_legacy_api_token(monkeypatch):
    """A developer shell's SIGNALO_API_TOKEN must not change test behaviour (#3).

    The legacy token-auth tests set the variable explicitly per test.
    """
    monkeypatch.delenv("SIGNALO_API_TOKEN", raising=False)
