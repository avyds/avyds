from __future__ import annotations

"""Reusable cycle runner for existing strategy code.

This module intentionally does not implement a backend, database, Telegram bot,
or SMS client. It calls the existing personal full-run runner lazily and exposes
a small cycle-oriented API that a future service/notification layer can call.

The legacy runner is loaded on first use (not at import time) so importing
``signalo.scheduler`` stays cheap and does not execute the large legacy module.
"""

import importlib.util
import json
import logging
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterable

from signalo.paths import OUTPUTS_DIR, REPO_ROOT

HERE = Path(__file__).resolve().parent
PROJECT_ROOT = REPO_ROOT
RUNNER_PATH = REPO_ROOT / "src" / "signalo" / "strategies" / "personal_full_run" / "legacy_run.py"
LOG = logging.getLogger(__name__)

# A profile expands to one Job per symbol x model; every Job then runs one
# strategy call per timeframe.  The shipped full scan is 150 symbols x 6 models
# = 900 jobs / 1800 strategy calls per cycle (bounded further by
# target_signals).  These ceilings leave several times that headroom while
# stopping a typo such as universe.limit=10000 with many models from queueing
# millions of network calls in a single cycle.
MAX_JOBS_PER_PROFILE = 5_000
MAX_TIMEFRAME_RUNS_PER_PROFILE = 10_000

_MAX_INTERVAL_MINUTES = 525_600  # one year; a larger schedule is a config error
_MAX_UNIVERSE_LIMIT = 10_000

_runner_module: Any | None = None
_runner_lock = threading.Lock()


def _runner() -> Any:
    """Load and cache the legacy runner on first use.

    The module is deliberately *not* registered in ``sys.modules``: importing
    ``signalo.scheduler`` must not populate
    ``sys.modules["personal_full_run_runner"]`` (or execute legacy_run at all).
    """
    global _runner_module
    if _runner_module is None:
        with _runner_lock:
            if _runner_module is None:
                spec = importlib.util.spec_from_file_location("personal_full_run_runner", RUNNER_PATH)
                if spec is None or spec.loader is None:
                    raise ImportError(f"Cannot load existing runner: {RUNNER_PATH}")
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                _runner_module = module
    return _runner_module


def _model_timeframes() -> dict[str, tuple[str, ...]]:
    return _runner().MODEL_TIMEFRAMES


def _top_150_usdt() -> list[str]:
    return _runner().TOP_150_USDT


def __getattr__(name: str) -> Any:
    """Keep the old public constants importable without eager loading."""
    if name == "MODEL_TIMEFRAMES":
        return _model_timeframes()
    if name == "TOP_150_USDT":
        return _top_150_usdt()
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


# Thin, patchable proxies so run_cycle keeps calling module-level names while
# the legacy module is only executed when a cycle actually runs.
def run_one(*args: Any, **kwargs: Any) -> dict[str, Any]:
    return _runner().run_one(*args, **kwargs)


def consolidate_symbol_signals(*args: Any, **kwargs: Any) -> dict[str, Any] | None:
    return _runner().consolidate_symbol_signals(*args, **kwargs)


def _jsonable(value: Any) -> Any:
    return _runner()._jsonable(value)


def _slug(text: str) -> str:
    return _runner()._slug(text)


@dataclass
class Job:
    symbol: str
    model: str
    timeframes: list[str]


@dataclass
class CycleProfile:
    name: str
    interval_minutes: int = 60
    enabled: bool = True
    models: list[str] = field(default_factory=list)
    symbols: list[str] = field(default_factory=list)
    timeframes: list[str] = field(default_factory=list)
    jobs: list[Job] = field(default_factory=list)
    target_signals: int = 10
    analysis_candles: int = 500
    chart_candles: int = 70
    output_dir: Path = OUTPUTS_DIR / "cycle_runs"

    @classmethod
    def from_dict(cls, data: dict[str, Any], base_dir: Path = OUTPUTS_DIR,
                  *, position: int | None = None) -> "CycleProfile":
        """Build a profile from one JSON object, validating every field.

        Output directory rule: absolute ``output_dir`` values are used as-is;
        relative ones are resolved against ``base_dir``, which defaults to
        ``OUTPUTS_DIR`` (``data/outputs``).  When ``output_dir`` is omitted the
        profile writes to ``base_dir/cycle_runs``, i.e. ``data/outputs/cycle_runs``
        by default, never next to ``profiles.json`` in the source tree.
        """
        if not isinstance(data, dict):
            raise ValueError(f"Profile entry must be an object, got {type(data).__name__}")
        raw_name = data.get("name")
        if raw_name is None or not str(raw_name).strip():
            where = f" at index {position}" if position is not None else ""
            raise ValueError(f"Profile entry{where} is missing a non-empty 'name'")
        name = str(raw_name).strip()

        def _bounded_int(field_name: str, raw: Any, minimum: int, maximum: int) -> int:
            # bool is an int subclass; reject it and non-integer values loudly.
            if isinstance(raw, bool) or (isinstance(raw, float) and not raw.is_integer()):
                raise ValueError(f"Profile {name}: {field_name} must be an integer between {minimum} and {maximum}")
            try:
                value = int(raw)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Profile {name}: {field_name} must be an integer between {minimum} and {maximum}") from exc
            if not minimum <= value <= maximum:
                raise ValueError(f"Profile {name}: {field_name} must be between {minimum} and {maximum}")
            return value

        def _string_list(field_name: str, raw: Any) -> list[str]:
            if not isinstance(raw, list):
                raise ValueError(f"Profile {name}: {field_name} must be a list of strings")
            values: list[str] = []
            for item in raw:
                if not isinstance(item, str) or not item.strip():
                    raise ValueError(f"Profile {name}: {field_name} must contain non-empty strings")
                values.append(item.strip())
            return values

        schedule = data.get("schedule", {})
        if schedule is None:
            schedule = {}
        if not isinstance(schedule, dict):
            raise ValueError(f"Profile {name}: schedule must be an object")
        interval = _bounded_int(
            "interval_minutes",
            schedule.get("every_minutes", data.get("interval_minutes", 60)),
            1, _MAX_INTERVAL_MINUTES,
        )

        enabled = data.get("enabled", True)
        if not isinstance(enabled, bool):
            raise ValueError(f"Profile {name}: enabled must be a boolean")

        symbols = [item.upper() for item in _string_list("symbols", data.get("symbols", []))]
        universe = data.get("universe", {})
        if universe is None:
            universe = {}
        if not isinstance(universe, dict):
            raise ValueError(f"Profile {name}: universe must be an object")
        source = universe.get("source", "fixed")
        if source != "fixed":
            raise ValueError(f"Profile {name}: universe.source must be 'fixed' (got {source!r})")
        if not symbols:
            limit = _bounded_int("universe.limit", universe.get("limit", 150), 0, _MAX_UNIVERSE_LIMIT)
            symbols = _top_150_usdt()[:limit]

        models = _string_list("models", data.get("models", []))
        default_tfs = _string_list("timeframes", data.get("timeframes", []))

        raw_jobs = data.get("jobs", [])
        if not isinstance(raw_jobs, list):
            raise ValueError(f"Profile {name}: jobs must be a list")
        jobs: list[Job] = []
        for index, item in enumerate(raw_jobs):
            if not isinstance(item, dict):
                raise ValueError(f"Profile {name}: jobs[{index}] must be an object")
            if item.get("symbol") is None or item.get("model") is None:
                raise ValueError(f"Profile {name}: jobs[{index}] requires both 'symbol' and 'model'")
            symbol = item["symbol"]
            if not isinstance(symbol, str) or not symbol.strip():
                raise ValueError(f"Profile {name}: jobs[{index}].symbol must be a non-empty string")
            model = str(item["model"]).strip()
            if model not in _model_timeframes():
                raise ValueError(f"Profile {name}: jobs[{index}] has unknown model {model!r}")
            raw_tfs = item.get("timeframes", list(_model_timeframes()[model]))
            if not isinstance(raw_tfs, (list, tuple)):
                raise ValueError(f"Profile {name}: jobs[{index}].timeframes must be a list of strings")
            timeframes = _string_list(f"jobs[{index}].timeframes", list(raw_tfs))
            if not timeframes:
                raise ValueError(f"Profile {name}: jobs[{index}].timeframes must not be empty")
            jobs.append(Job(symbol=symbol.strip().upper(), model=model, timeframes=timeframes))

        for model in models:
            if model not in _model_timeframes():
                raise ValueError(f"Profile {name}: unknown model {model!r}")

        if not jobs:
            for model in models:
                tfs = default_tfs or list(_model_timeframes()[model])
                jobs.extend(Job(symbol=symbol, model=model, timeframes=tfs) for symbol in symbols)

        if len(jobs) > MAX_JOBS_PER_PROFILE:
            raise ValueError(
                f"Profile {name}: expands to {len(jobs)} jobs, above the limit of {MAX_JOBS_PER_PROFILE}"
            )
        timeframe_runs = sum(len(job.timeframes) for job in jobs)
        if timeframe_runs > MAX_TIMEFRAME_RUNS_PER_PROFILE:
            raise ValueError(
                f"Profile {name}: expands to {timeframe_runs} timeframe runs, "
                f"above the limit of {MAX_TIMEFRAME_RUNS_PER_PROFILE}"
            )

        raw_output = data.get("output_dir")
        if raw_output is None or not str(raw_output).strip():
            output = Path(base_dir) / "cycle_runs"
        elif not isinstance(raw_output, (str, Path)):
            raise ValueError(f"Profile {name}: output_dir must be a path string")
        else:
            output = Path(raw_output).expanduser()
            if not output.is_absolute():
                output = Path(base_dir) / output
        output = output.resolve()

        # Bounds mirror the legacy API contracts (personal/fast-signal): analysis
        # candles 80..20000, chart candles 15..300. Rejecting a negative
        # target_signals (previously clamped to 0 == "unlimited") fails loudly.
        return cls(
            name=name, interval_minutes=interval, enabled=enabled,
            models=models, symbols=symbols, timeframes=default_tfs, jobs=jobs,
            target_signals=_bounded_int("target_signals", data.get("target_signals", 10), 0, 10_000),
            analysis_candles=_bounded_int("analysis_candles", data.get("analysis_candles", 500), 80, 20_000),
            chart_candles=_bounded_int("chart_candles", data.get("chart_candles", 70), 15, 300), output_dir=output,
        )


def load_profiles(path: str | Path) -> list[CycleProfile]:
    config_path = Path(path).resolve()
    try:
        data = json.loads(config_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON in {config_path}: {exc}") from exc
    if isinstance(data, list):
        raw_profiles = data
    elif isinstance(data, dict):
        raw_profiles = data.get("profiles", [])
    else:
        raise ValueError(f"{config_path}: configuration must be an object or a list")
    if not isinstance(raw_profiles, list):
        raise ValueError("Configuration must contain a 'profiles' list")
    profiles: list[CycleProfile] = []
    seen: set[str] = set()
    for index, item in enumerate(raw_profiles):
        profile = CycleProfile.from_dict(item, position=index)
        if profile.name in seen:
            raise ValueError(f"Duplicate profile name {profile.name!r} at index {index}")
        seen.add(profile.name)
        profiles.append(profile)
    return profiles


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(_jsonable(payload), indent=2, ensure_ascii=False), encoding="utf-8")


def run_cycle(profile: CycleProfile, on_signal: Callable[[dict[str, Any]], None] | None = None) -> dict[str, Any]:
    """Run one profile cycle and return a notification-ready in-memory payload."""
    started = datetime.now(timezone.utc)
    cycle_id = started.strftime("%Y%m%dT%H%M%SZ")
    cycle_dir = profile.output_dir / _slug(profile.name) / cycle_id
    cycle_dir.mkdir(parents=True, exist_ok=True)
    raw_rows: list[dict[str, Any]] = []
    accepted: list[dict[str, Any]] = []
    grouped: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for index, job in enumerate(profile.jobs, 1):
        if profile.target_signals and len(accepted) >= profile.target_signals:
            break
        per_job: list[dict[str, Any]] = []
        for timeframe in job.timeframes:
            item_dir = cycle_dir / _slug(job.model) / _slug(job.symbol) / _slug(timeframe)
            print(f"[{index}/{len(profile.jobs)}] {job.model} {job.symbol} {timeframe}", flush=True)
            row = run_one(job.model, job.symbol, timeframe, item_dir, profile.analysis_candles, profile.chart_candles)
            report = row.pop("report", None)
            if report is not None:
                _write_json(item_dir / "result.json", report)
            raw_rows.append(row)
            per_job.append(row)
        grouped[(job.symbol, job.model)] = per_job
        consolidated = consolidate_symbol_signals(per_job, job.timeframes)
        if consolidated is not None:
            consolidated["accepted_rank"] = len(accepted) + 1
            accepted.append(consolidated)
            if on_signal:
                on_signal(consolidated)
    payload = {
        "profile": profile.name,
        "cycle_id": cycle_id,
        "started_at_utc": started.isoformat(),
        "finished_at_utc": datetime.now(timezone.utc).isoformat(),
        "target_signals": profile.target_signals,
        "raw_results": raw_rows,
        "accepted_signals": accepted,
        "items_attempted": len(raw_rows),
        "successful_items": sum(1 for row in raw_rows if row.get("ok")),
        "accepted_count": len(accepted),
    }
    _write_json(cycle_dir / "cycle_result.json", payload)
    return payload


def run_forever(profiles: Iterable[CycleProfile], on_signal: Callable[[dict[str, Any]], None] | None = None,
                sleep_fn: Callable[[float], None] = time.sleep) -> None:
    """Run enabled profiles forever. Ctrl+C is the intended shutdown mechanism.

    Each profile cycle is isolated: an exception is logged and the loop moves
    on to the next profile, whose schedule is unaffected.  Loop state is keyed
    by position, so two profiles sharing a name cannot shadow each other.
    """
    profiles = [profile for profile in profiles if profile.enabled]
    if not profiles:
        raise ValueError("No enabled cycle profiles")
    next_run = [0.0] * len(profiles)
    while True:
        now = time.monotonic()
        for index, profile in enumerate(profiles):
            if now >= next_run[index]:
                print(f"\n=== cycle {profile.name} {datetime.now(timezone.utc).isoformat()} ===", flush=True)
                try:
                    run_cycle(profile, on_signal=on_signal)
                except Exception:  # noqa: BLE001 - one profile must not stop the scheduler
                    LOG.exception("Cycle failed for profile %s; continuing with the next profile", profile.name)
                finally:
                    next_run[index] = time.monotonic() + profile.interval_minutes * 60
        sleep_fn(1.0)
