from __future__ import annotations

import importlib.util
from pathlib import Path


from signalo.paths import REPO_ROOT
ROOT = REPO_ROOT
SPEC = importlib.util.spec_from_file_location("personal_full_run_runner", REPO_ROOT / "src" / "signalo" / "strategies" / "personal_full_run" / "legacy_run.py")
RUNNER = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(RUNNER)


def test_nested_native_manual_signal_is_ranked_actionable_without_inventing_levels():
    report = {
        "status": "WAITING",
        "manual_signal": {
            "is_actionable": True,
            "direction": "LONG",
            "entry": 100.0,
            "take_profit": 110.0,
            "stop_loss": 95.0,
            "risk_reward_ratio": 2.0,
        },
    }
    score, label = RUNNER.score_result(report)
    assert label == "ACTIONABLE"
    assert score >= 70.0
    fields = RUNNER.signal_fields(report)
    assert fields["entry"] == 100.0
    assert fields["tp"] == 110.0
    assert fields["sl"] == 95.0
    assert fields["ror"] == 2.0


def test_incomplete_native_signal_stays_observation():
    report = {
        "status": "WAITING",
        "manual_signal": {
            "is_actionable": True,
            "direction": "LONG",
            "entry": 100.0,
            "stop_loss": 95.0,
        },
    }
    _, label = RUNNER.score_result(report)
    assert label == "OBSERVATION"


def test_pending_entry_preparation_is_not_actionable_even_with_valid_flag():
    report = {
        "signal": {"status": "PENDING_ENTRY", "direction": "short",
                   "take_profit": 90.0, "stop_loss": 110.0},
        "execution": {"status": "VALID"},
        "manual_signal": {"classification": "PREPARATION",
                           "is_actionable": False, "direction": "short"},
    }
    _, label = RUNNER.score_result(report)
    assert label == "OBSERVATION"
