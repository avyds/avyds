"""Backward-compatibility tests for the legacy CLI wrapper."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from signalo.cli import SESSIONS, _risk, auto_leverage, run_prediction, session_filter
from signalo.paths import SAMPLE_CRYPTO_CSV


def test_cli_still_exports_legacy_helpers() -> None:
    assert callable(session_filter)
    assert callable(_risk)
    assert callable(auto_leverage)
    assert "utc" in SESSIONS
    assert SESSIONS["utc"] == "UTC"


@pytest.mark.slow  # full training pass, >40s measured
def test_run_prediction_writes_legacy_artifacts(tmp_path: Path) -> None:
    result = run_prediction(
        raw_csv=str(SAMPLE_CRYPTO_CSV),
        output_dir=tmp_path,
        candles=300,
        analysis="technical",
        method="ml",
        futures=True,
    )

    assert set(result["datasets"]) == {"technical", "fundamental", "candle"}
    for path in result["datasets"].values():
        assert os.path.exists(path)
    assert os.path.exists(result["summary_txt"])
    assert os.path.exists(result["summary_json"])
    assert Path(result["summary_txt"]).read_text(encoding="utf-8")
    assert Path(result["summary_json"]).read_text(encoding="utf-8")

    assert result["risk"]["leverage"] == result["leverage_analysis"][
        "applied_leverage"
    ]
    assert set(result["models"]) == {"ml_technical"}
    assert any(path.endswith("_technical.csv") for path in result["datasets"].values())
