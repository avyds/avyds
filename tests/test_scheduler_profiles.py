"""Unit tests for the cycle scheduler profile loading and loop (issue #52)."""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
from pathlib import Path

import pytest

from signalo.paths import OUTPUTS_DIR
from signalo.scheduler import cycle_runner
from signalo.scheduler.cycle_runner import (
    MAX_JOBS_PER_PROFILE,
    MAX_TIMEFRAME_RUNS_PER_PROFILE,
    CycleProfile,
    load_profiles,
    run_forever,
)

ROOT = Path(__file__).resolve().parents[1]
PROFILES_JSON = ROOT / "src" / "signalo" / "scheduler" / "profiles.json"
VALID_MODEL = "scalp_vwap_pullback"


def _profile(**overrides):
    data = {"name": "t", "symbols": ["BTCUSDT"]}
    data.update(overrides)
    return CycleProfile.from_dict(data)


# --- lazy loading -----------------------------------------------------------

def test_importing_scheduler_does_not_execute_legacy_runner():
    """Acceptance: import signalo.scheduler must not populate the runner module."""
    code = (
        "import sys\n"
        "import signalo.scheduler\n"
        "polluted = sorted(name for name in sys.modules if 'personal_full_run' in name)\n"
        "assert not polluted, polluted\n"
        "assert 'personal_full_run_runner' not in sys.modules\n"
        "print('clean')\n"
    )
    env = {**os.environ, "PYTHONPATH": str(ROOT / "src")}
    result = subprocess.run(
        [sys.executable, "-c", code], cwd=ROOT, env=env, capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.strip() == "clean"


def test_lazy_loader_never_registers_runner_in_sys_modules():
    assert cycle_runner._model_timeframes()
    assert "personal_full_run_runner" not in sys.modules


# --- from_dict validation ---------------------------------------------------

def test_missing_name_is_value_error_not_key_error():
    with pytest.raises(ValueError, match="name"):
        CycleProfile.from_dict({})
    with pytest.raises(ValueError, match="name"):
        CycleProfile.from_dict({"name": "   "})


def test_unknown_model_names_profile():
    with pytest.raises(ValueError, match=r"Profile bad_model: unknown model 'nope'"):
        CycleProfile.from_dict({"name": "bad_model", "models": ["nope"]})


@pytest.mark.parametrize("data, expected", [
    ({"schedule": "hourly"}, "schedule"),
    ({"enabled": "yes"}, "enabled"),
    ({"symbols": "BTCUSDT"}, "symbols"),
    ({"universe": []}, "universe"),
    ({"universe": {"source": "dynamic"}}, "universe.source"),
    ({"models": "scalp_vwap_pullback"}, "models"),
    ({"models": ["nope"]}, "unknown model"),
    ({"timeframes": "5m"}, "timeframes"),
    ({"jobs": {"symbol": "BTCUSDT"}}, "jobs"),
    ({"jobs": [{"symbol": "BTCUSDT"}]}, "requires both"),
    ({"jobs": [{"model": VALID_MODEL}]}, "requires both"),
    ({"jobs": [{"symbol": "BTCUSDT", "model": "nope"}]}, "unknown model"),
    ({"jobs": [{"symbol": "BTCUSDT", "model": VALID_MODEL, "timeframes": "5m"}]}, "timeframes"),
    ({"jobs": [{"symbol": "BTCUSDT", "model": VALID_MODEL, "timeframes": []}]}, "must not be empty"),
    ({"output_dir": 123}, "output_dir"),
    ({"interval_minutes": "soon"}, "interval_minutes"),
    ({"interval_minutes": 0}, "interval_minutes"),
])
def test_malformed_profile_fields_raise_value_error_naming_profile(data, expected):
    with pytest.raises(ValueError, match="broken") as caught:
        CycleProfile.from_dict({"name": "broken", **data})
    assert expected in str(caught.value)


def test_load_profiles_rejects_duplicate_names(tmp_path):
    config = tmp_path / "profiles.json"
    config.write_text(json.dumps({"profiles": [
        {"name": "same", "symbols": ["BTCUSDT"]},
        {"name": "same", "symbols": ["ETHUSDT"]},
    ]}), encoding="utf-8")
    with pytest.raises(ValueError, match="Duplicate profile name 'same'"):
        load_profiles(config)


def test_load_profiles_reports_entry_index_for_missing_name(tmp_path):
    config = tmp_path / "profiles.json"
    config.write_text(json.dumps({"profiles": [{"symbols": ["BTCUSDT"]}]}), encoding="utf-8")
    with pytest.raises(ValueError, match="index 0"):
        load_profiles(config)


def test_load_profiles_accepts_bare_list(tmp_path):
    config = tmp_path / "profiles.json"
    config.write_text(json.dumps([{"name": "one", "symbols": ["BTCUSDT"]}]), encoding="utf-8")
    assert [p.name for p in load_profiles(config)] == ["one"]


# --- output directory rule --------------------------------------------------

def test_output_dir_defaults_to_outputs_dir():
    assert _profile().output_dir == (OUTPUTS_DIR / "cycle_runs").resolve()


def test_relative_output_dir_resolves_under_base_dir():
    profile = _profile(output_dir="runs")
    assert profile.output_dir == (OUTPUTS_DIR / "runs").resolve()


def test_relative_output_dir_honours_explicit_base_dir(tmp_path):
    profile = CycleProfile.from_dict(
        {"name": "t", "symbols": ["BTCUSDT"], "output_dir": "runs"}, base_dir=tmp_path
    )
    assert profile.output_dir == (tmp_path / "runs").resolve()


def test_absolute_output_dir_is_kept(tmp_path):
    profile = _profile(output_dir=str(tmp_path / "elsewhere"))
    assert profile.output_dir == (tmp_path / "elsewhere").resolve()


# --- expansion guard --------------------------------------------------------

def test_default_profile_expansion_is_known_and_within_guard():
    profiles = load_profiles(PROFILES_JSON)
    full = profiles[0]
    # Evidence for the issue: 6 models x 150 symbols = 900 jobs, 1800 runs.
    assert len(full.jobs) == 900
    assert sum(len(job.timeframes) for job in full.jobs) == 1800
    assert full.output_dir == (OUTPUTS_DIR / "cycle_runs").resolve()
    assert len(full.jobs) <= MAX_JOBS_PER_PROFILE
    assert sum(len(job.timeframes) for job in full.jobs) <= MAX_TIMEFRAME_RUNS_PER_PROFILE


def test_profile_expansion_above_job_limit_is_rejected():
    data = {
        "name": "huge",
        "symbols": [f"SYM{index}USDT" for index in range(100)],
        "models": [VALID_MODEL] * 60,  # 6000 jobs
    }
    with pytest.raises(ValueError, match=r"Profile huge: expands to 6000 jobs"):
        CycleProfile.from_dict(data)


def test_profile_expansion_above_timeframe_run_limit_is_rejected():
    data = {
        "name": "wide",
        "symbols": [f"SYM{index}USDT" for index in range(100)],
        "models": [VALID_MODEL] * 40,  # 4000 jobs x 3 timeframes = 12000 runs
        "timeframes": ["5m", "15m", "1h"],
    }
    with pytest.raises(ValueError, match=r"Profile wide: expands to 12000 timeframe runs"):
        CycleProfile.from_dict(data)


# --- run_forever isolation --------------------------------------------------

def test_run_forever_continues_after_failing_profile(monkeypatch, caplog):
    calls: list[str] = []

    def fake_run_cycle(profile, on_signal=None):
        calls.append(profile.name)
        if profile.name == "broken":
            raise RuntimeError("boom")
        return {}

    monkeypatch.setattr(cycle_runner, "run_cycle", fake_run_cycle)

    def stop(_seconds):
        raise KeyboardInterrupt

    profiles = [CycleProfile(name="broken", interval_minutes=5), CycleProfile(name="healthy", interval_minutes=5)]
    with caplog.at_level(logging.ERROR), pytest.raises(KeyboardInterrupt):
        run_forever(profiles, sleep_fn=stop)

    assert calls == ["broken", "healthy"]
    failures = [record for record in caplog.records if record.exc_info]
    assert failures and "broken" in failures[0].getMessage()


def test_run_forever_keys_schedule_state_by_index_not_name(monkeypatch):
    calls: list[str] = []

    def fake_run_cycle(profile, on_signal=None):
        calls.append(profile.name)
        return {}

    monkeypatch.setattr(cycle_runner, "run_cycle", fake_run_cycle)

    def stop(_seconds):
        raise KeyboardInterrupt

    # Two profiles share a name: both must run in the first pass.  A dict keyed
    # by name would mark the first one as scheduled and silently skip the second.
    profiles = [CycleProfile(name="dup", interval_minutes=60), CycleProfile(name="dup", interval_minutes=60)]
    with pytest.raises(KeyboardInterrupt):
        run_forever(profiles, sleep_fn=stop)
    assert calls == ["dup", "dup"]


def test_run_forever_requires_an_enabled_profile():
    with pytest.raises(ValueError, match="No enabled cycle profiles"):
        run_forever([CycleProfile(name="off", enabled=False)])


# --- lazy public constants and runner proxies -------------------------------

def test_module_getattr_exposes_legacy_constants_lazily():
    assert cycle_runner.MODEL_TIMEFRAMES
    assert len(cycle_runner.TOP_150_USDT) == 150
    with pytest.raises(AttributeError, match="NOPE"):
        cycle_runner.NOPE


def test_legacy_runner_is_loaded_once_and_cached():
    assert cycle_runner._runner() is cycle_runner._runner()


def test_proxies_delegate_to_the_legacy_runner(monkeypatch):
    calls = []

    class FakeRunner:
        def run_one(self, *args, **kwargs):
            calls.append(("run_one", args, kwargs))
            return {"ok": True}

        def consolidate_symbol_signals(self, *args, **kwargs):
            calls.append(("consolidate_symbol_signals", args, kwargs))
            return {"signal": "x"}

        def _jsonable(self, value):
            calls.append(("_jsonable", value))
            return value

        def _slug(self, value):
            calls.append(("_slug", value))
            return f"slug-{value}"

    monkeypatch.setattr(cycle_runner, "_runner", lambda: FakeRunner())
    assert cycle_runner.run_one("m", "s", "1h", "dir", 1, 2) == {"ok": True}
    assert cycle_runner.consolidate_symbol_signals([{"a": 1}], ["1h"]) == {"signal": "x"}
    assert cycle_runner._jsonable({"x": 1}) == {"x": 1}
    assert cycle_runner._slug("a b") == "slug-a b"
    assert calls == [
        ("run_one", ("m", "s", "1h", "dir", 1, 2), {}),
        ("consolidate_symbol_signals", ([{"a": 1}], ["1h"]), {}),
        ("_jsonable", {"x": 1}),
        ("_slug", "a b"),
    ]


# --- run_cycle -------------------------------------------------------------

def test_run_cycle_writes_contained_artifacts_and_stops_at_target(tmp_path, monkeypatch):
    profile = CycleProfile.from_dict({
        "name": "../evil/name",
        "symbols": ["btcusdt", "ethusdt"],
        "models": [VALID_MODEL],
        "timeframes": ["1h"],
        "target_signals": 1,
        "output_dir": str(tmp_path),
    })
    attempts = []

    def fake_run_one(model, symbol, timeframe, item_dir, analysis, chart):
        attempts.append((model, symbol, timeframe, Path(item_dir)))
        return {"ok": True, "symbol": symbol, "timeframe": timeframe, "report": {"r": 1}}

    monkeypatch.setattr(cycle_runner, "run_one", fake_run_one)
    monkeypatch.setattr(
        cycle_runner, "consolidate_symbol_signals",
        lambda rows, timeframes: {"signal": "accepted"} if rows else None,
    )
    received = []
    payload = cycle_runner.run_cycle(profile, on_signal=received.append)

    # target_signals=1 is reached after the first job: the second is not queued.
    assert len(attempts) == 1
    assert payload["items_attempted"] == 1
    assert payload["successful_items"] == 1
    assert payload["accepted_count"] == 1
    assert payload["accepted_signals"] == [{"signal": "accepted", "accepted_rank": 1}]
    assert received == payload["accepted_signals"]

    files = [path for path in tmp_path.rglob("*") if path.is_file()]
    assert {path.name for path in files} == {"result.json", "cycle_result.json"}
    # The raw name stays in the payload, but path separators are slugged away:
    # every artifact resolves under the profile output dir.
    assert payload["profile"] == "../evil/name"
    for path in files:
        assert path.resolve().is_relative_to(tmp_path.resolve())


def test_run_cycle_records_failed_job_without_report(tmp_path, monkeypatch):
    profile = CycleProfile.from_dict({
        "name": "p", "symbols": ["BTCUSDT"], "models": [VALID_MODEL],
        "timeframes": ["1h"], "output_dir": str(tmp_path),
    })
    monkeypatch.setattr(cycle_runner, "run_one", lambda *args, **kwargs: {"ok": False})
    monkeypatch.setattr(cycle_runner, "consolidate_symbol_signals", lambda rows, timeframes: None)

    payload = cycle_runner.run_cycle(profile)
    assert payload["items_attempted"] == 1
    assert payload["successful_items"] == 0
    assert payload["accepted_count"] == 0
    assert [path.name for path in tmp_path.rglob("*") if path.is_file()] == ["cycle_result.json"]


# --- load_profiles error mapping --------------------------------------------

def test_load_profiles_rejects_invalid_json(tmp_path):
    config = tmp_path / "bad.json"
    config.write_text("{nope", encoding="utf-8")
    with pytest.raises(ValueError, match="Invalid JSON"):
        load_profiles(config)


def test_load_profiles_rejects_scalar_configuration(tmp_path):
    config = tmp_path / "scalar.json"
    config.write_text('"x"', encoding="utf-8")
    with pytest.raises(ValueError, match="must be an object or a list"):
        load_profiles(config)


def test_load_profiles_rejects_non_list_profiles(tmp_path):
    config = tmp_path / "profiles.json"
    config.write_text('{"profiles": "x"}', encoding="utf-8")
    with pytest.raises(ValueError, match="'profiles' list"):
        load_profiles(config)


def test_load_profiles_empty_object_is_empty_list(tmp_path):
    config = tmp_path / "profiles.json"
    config.write_text("{}", encoding="utf-8")
    assert load_profiles(config) == []


# --- remaining from_dict bounds --------------------------------------------

@pytest.mark.parametrize("field_name, value, expected", [
    ("interval_minutes", True, "interval_minutes must be an integer"),
    ("interval_minutes", 1.5, "interval_minutes must be an integer"),
    ("interval_minutes", 525_601, "interval_minutes must be between"),
    ("target_signals", -1, "target_signals must be between"),
    ("analysis_candles", 79, "analysis_candles must be between"),
    ("analysis_candles", 20_001, "analysis_candles must be between"),
    ("chart_candles", 14, "chart_candles must be between"),
    ("chart_candles", 301, "chart_candles must be between"),
])
def test_bounded_profile_fields_reject_out_of_range(field_name, value, expected):
    with pytest.raises(ValueError, match=expected):
        CycleProfile.from_dict({"name": "broken", "symbols": ["BTCUSDT"], field_name: value})


@pytest.mark.parametrize("limit", [-1, 10_001])
def test_universe_limit_is_bounded(limit):
    with pytest.raises(ValueError, match=r"universe\.limit must be between"):
        CycleProfile.from_dict({"name": "broken", "universe": {"limit": limit}})


def test_from_dict_accepts_integral_float_and_timeframe_tuple():
    integral = CycleProfile.from_dict(
        {"name": "t", "symbols": ["BTCUSDT"], "interval_minutes": 2.0})
    assert integral.interval_minutes == 2
    jobbed = CycleProfile.from_dict({
        "name": "t",
        "jobs": [{"symbol": "btcusdt", "model": VALID_MODEL, "timeframes": ("1h",)}],
    })
    assert jobbed.jobs[0].symbol == "BTCUSDT"
    assert jobbed.jobs[0].timeframes == ["1h"]


def test_from_dict_blank_output_dir_uses_default():
    profile = CycleProfile.from_dict({"name": "t", "symbols": ["BTCUSDT"], "output_dir": "  "})
    assert profile.output_dir == (OUTPUTS_DIR / "cycle_runs").resolve()


# --- CLI entry point -------------------------------------------------------

def test_scheduler_main_once_runs_only_enabled_profiles(monkeypatch, capsys):
    from signalo.scheduler import scheduler as scheduler_module

    profiles = [CycleProfile(name="on", enabled=True), CycleProfile(name="off", enabled=False)]
    monkeypatch.setattr(scheduler_module, "load_profiles", lambda path: profiles)
    monkeypatch.setattr(scheduler_module, "run_cycle", lambda profile: {"accepted_count": 2})
    monkeypatch.setattr(sys, "argv", ["scheduler", "--once"])

    assert scheduler_module.main() == 0
    output = capsys.readouterr().out
    assert '"profile": "on"' in output
    assert "off" not in output


def test_scheduler_main_recovers_from_keyboard_interrupt(monkeypatch, capsys):
    from signalo.scheduler import scheduler as scheduler_module

    monkeypatch.setattr(scheduler_module, "load_profiles", lambda path: [CycleProfile(name="p")])

    def interrupt(profiles):
        raise KeyboardInterrupt

    monkeypatch.setattr(scheduler_module, "run_forever", interrupt)
    monkeypatch.setattr(sys, "argv", ["scheduler"])

    assert scheduler_module.main() == 0
    assert "Cycle scheduler stopped." in capsys.readouterr().out
