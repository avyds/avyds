from __future__ import annotations

"""Reusable cycle runner for existing strategy code.

This module intentionally does not implement a backend, database, Telegram bot,
or SMS client. It imports the existing personal full-run runner and exposes a
small cycle-oriented API that a future service/notification layer can call.
"""

import importlib.util
import json
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterable

from signalo.paths import OUTPUTS_DIR, REPO_ROOT

HERE = Path(__file__).resolve().parent
PROJECT_ROOT = REPO_ROOT
RUNNER_PATH = REPO_ROOT / "src" / "signalo" / "strategies" / "personal_full_run" / "legacy_run.py"
_spec = importlib.util.spec_from_file_location("personal_full_run_runner", RUNNER_PATH)
if _spec is None or _spec.loader is None:
    raise ImportError(f"Cannot load existing runner: {RUNNER_PATH}")
_runner = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = _runner
_spec.loader.exec_module(_runner)

MODEL_TIMEFRAMES = _runner.MODEL_TIMEFRAMES
TOP_150_USDT = _runner.TOP_150_USDT
run_one = _runner.run_one
consolidate_symbol_signals = _runner.consolidate_symbol_signals
_jsonable = _runner._jsonable
_slug = _runner._slug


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
    def from_dict(cls, data: dict[str, Any], base_dir: Path = HERE) -> "CycleProfile":
        name = str(data["name"])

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

        schedule = data.get("schedule") or {}
        interval = int(schedule.get("every_minutes", data.get("interval_minutes", 60)))
        universe = data.get("universe") or {}
        symbols = [str(x).upper() for x in data.get("symbols", [])]
        if not symbols and universe.get("source", "fixed") == "fixed":
            limit = _bounded_int("universe.limit", universe.get("limit", 150), 0, 10_000)
            symbols = TOP_150_USDT[:limit]
        jobs = [
            Job(
                symbol=str(item["symbol"]).upper(),
                model=str(item["model"]),
                timeframes=[str(x) for x in item.get("timeframes", MODEL_TIMEFRAMES[str(item["model"])])],
            )
            for item in data.get("jobs", [])
        ]
        models = [str(x) for x in data.get("models", [])]
        default_tfs = [str(x) for x in data.get("timeframes", [])]
        if not jobs:
            for model in models:
                tfs = default_tfs or list(MODEL_TIMEFRAMES[model])
                jobs.extend(Job(symbol=symbol, model=model, timeframes=tfs) for symbol in symbols)
        output = Path(data.get("output_dir", base_dir / "runs"))
        if not output.is_absolute():
            output = (base_dir / output).resolve()
        if interval < 1:
            raise ValueError(f"Profile {name}: interval_minutes must be positive")
        # Bounds mirror the legacy API contracts (personal/fast-signal): analysis
        # candles 80..20000, chart candles 15..300. Rejecting a negative
        # target_signals (previously clamped to 0 == "unlimited") fails loudly.
        return cls(
            name=name, interval_minutes=interval, enabled=bool(data.get("enabled", True)),
            models=models, symbols=symbols, timeframes=default_tfs, jobs=jobs,
            target_signals=_bounded_int("target_signals", data.get("target_signals", 10), 0, 10_000),
            analysis_candles=_bounded_int("analysis_candles", data.get("analysis_candles", 500), 80, 20_000),
            chart_candles=_bounded_int("chart_candles", data.get("chart_candles", 70), 15, 300), output_dir=output,
        )


def load_profiles(path: str | Path) -> list[CycleProfile]:
    config_path = Path(path).resolve()
    data = json.loads(config_path.read_text(encoding="utf-8"))
    raw_profiles = data.get("profiles", data if isinstance(data, list) else [])
    if not isinstance(raw_profiles, list):
        raise ValueError("Configuration must contain a 'profiles' list")
    return [CycleProfile.from_dict(item, config_path.parent) for item in raw_profiles]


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
    """Run enabled profiles forever. Ctrl+C is the intended shutdown mechanism."""
    profiles = [profile for profile in profiles if profile.enabled]
    if not profiles:
        raise ValueError("No enabled cycle profiles")
    next_run = {profile.name: 0.0 for profile in profiles}
    while True:
        now = time.monotonic()
        for profile in profiles:
            if now >= next_run[profile.name]:
                print(f"\n=== cycle {profile.name} {datetime.now(timezone.utc).isoformat()} ===", flush=True)
                run_cycle(profile, on_signal=on_signal)
                next_run[profile.name] = time.monotonic() + profile.interval_minutes * 60
        sleep_fn(1.0)
