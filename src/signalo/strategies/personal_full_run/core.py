"""Production service layer for the personal full-run feature.

This module is intentionally independent from HTTP.  FastAPI, a worker, a CLI,
or another backend adapter can all call the same service methods.
"""
from __future__ import annotations

import csv
import importlib.util
import json
import logging
import threading
import traceback
import uuid
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from signalo.core.errors import ClientInputError
from signalo.core.public import public_path, sanitize_public
from signalo.paths import OUTPUTS_DIR, REPO_ROOT
ROOT = REPO_ROOT
LOG = logging.getLogger(__name__)
LEGACY_PATH = Path(__file__).with_name("legacy_run.py")
_spec = importlib.util.spec_from_file_location("personal_full_run_legacy", LEGACY_PATH)
if _spec is None or _spec.loader is None:
    raise ImportError(f"Cannot load legacy runner: {LEGACY_PATH}")
_legacy = importlib.util.module_from_spec(_spec)
import sys
sys.modules[_spec.name] = _legacy
_spec.loader.exec_module(_legacy)


@dataclass(frozen=True)
class ScanRequest:
    model: str
    symbols: list[str] | None = None
    timeframes: list[str] | None = None
    limit: int = 150
    analysis_candles: int = 500
    chart_candles: int = 70
    top: int = 10
    output_dir: str | None = None
    stop_on_error: bool = False


@dataclass
class JobRecord:
    job_id: str
    status: str = "QUEUED"
    created_at_utc: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    started_at_utc: str | None = None
    finished_at_utc: str | None = None
    request: dict[str, Any] = field(default_factory=dict)
    output_dir: str | None = None
    items_attempted: int = 0
    successful_items: int = 0
    failed_items: int = 0
    top_signals: list[dict[str, Any]] = field(default_factory=list)
    error: str | None = None

    def public(self) -> dict[str, Any]:
        # Never serialize tracebacks or absolute output paths (#37); the
        # absolute run root stays in the non-field ``output_root`` attribute.
        return sanitize_public(_plain(asdict(self)))

    @property
    def output_root(self) -> str | None:
        """Absolute run root for server-side file access; never serialized."""
        return getattr(self, "_output_root", None)

    @output_root.setter
    def output_root(self, value: str | None) -> None:
        self._output_root = value


def _plain(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    if isinstance(value, Path):
        return str(value)
    try:
        import numpy as np
        if isinstance(value, np.generic):
            return value.item()
    except Exception:
        pass
    return value


class PersonalFullRunService:
    """Application service that delegates to the project's existing strategies."""

    def __init__(self, project_root: Path | None = None, max_workers: int = 1):
        self.project_root = Path(project_root or ROOT).resolve()
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="personal-full-run")
        self._jobs: dict[str, JobRecord] = {}
        self._futures: dict[str, Future] = {}
        self._lock = threading.RLock()

    @property
    def available_models(self) -> dict[str, tuple[str, ...]]:
        return dict(_legacy.MODEL_TIMEFRAMES)

    @property
    def universe(self) -> list[str]:
        return list(_legacy.TOP_150_USDT)

    def validate(self, request: ScanRequest) -> ScanRequest:
        if request.model not in self.available_models:
            raise ClientInputError("unsupported model")
        if request.analysis_candles < 80:
            raise ClientInputError("analysis_candles must be at least 80")
        if not 1 <= request.limit <= len(self.universe):
            raise ClientInputError("limit must be between 1 and the universe size")
        symbols = [x.strip().upper() for x in request.symbols or self.universe[:request.limit] if x and x.strip()]
        timeframes = [x.strip() for x in request.timeframes or self.available_models[request.model] if x and x.strip()]
        if not symbols or not timeframes:
            raise ClientInputError("symbols and timeframes must not be empty")
        return ScanRequest(model=request.model, symbols=symbols, timeframes=timeframes,
                           limit=request.limit, analysis_candles=request.analysis_candles,
                           chart_candles=request.chart_candles, top=max(1, request.top),
                           output_dir=request.output_dir, stop_on_error=request.stop_on_error)

    def find_signal(self, model: str, symbol: str, timeframe: str, analysis_candles: int = 500,
                    chart_candles: int = 70, output_dir: str | None = None,
                    save_chart: bool = True) -> dict[str, Any]:
        """Run exactly one model/symbol/timeframe and return the persisted result."""
        request = self.validate(ScanRequest(model=model, symbols=[symbol], timeframes=[timeframe],
                                             analysis_candles=analysis_candles,
                                             chart_candles=chart_candles, limit=1,
                                             output_dir=output_dir))
        root = self._make_output_dir(request, prefix="signal")
        item_dir = root / _legacy._slug(model) / _legacy._slug(request.symbols[0]) / _legacy._slug(request.timeframes[0])
        item_dir.mkdir(parents=True, exist_ok=True)
        row = _legacy.run_one(model, request.symbols[0], request.timeframes[0], item_dir,
                              request.analysis_candles, request.chart_candles, save_chart=save_chart)
        report = row.pop("report", None)
        if report is not None:
            (item_dir / "result.json").write_text(json.dumps(_plain(report), ensure_ascii=False, indent=2), encoding="utf-8")
        row["output_dir"] = str(root)
        return _plain(row)

    def start_scan(self, request: ScanRequest) -> JobRecord:
        request = self.validate(request)
        job_id = uuid.uuid4().hex
        record = JobRecord(job_id=job_id, request=sanitize_public(_plain(asdict(request))))
        with self._lock:
            self._jobs[job_id] = record
            self._futures[job_id] = self._executor.submit(self._execute_scan, job_id, request)
        return record

    def get_job(self, job_id: str) -> JobRecord | None:
        with self._lock:
            return self._jobs.get(job_id)

    def cancel(self, job_id: str) -> bool:
        with self._lock:
            future = self._futures.get(job_id)
            record = self._jobs.get(job_id)
            if not future or not record:
                return False
            cancelled = future.cancel()
            if cancelled:
                record.status = "CANCELLED"
                record.finished_at_utc = datetime.now(timezone.utc).isoformat()
            return cancelled

    def shutdown(self, wait: bool = False) -> None:
        self._executor.shutdown(wait=wait, cancel_futures=not wait)

    def _make_output_dir(self, request: ScanRequest, prefix: str = "scan") -> Path:
        if request.output_dir:
            root = Path(request.output_dir)
            if not root.is_absolute():
                root = self.project_root / root
        else:
            stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
            root = OUTPUTS_DIR / "personal_full_run" / "runs" / f"{prefix}_{_legacy._slug(request.model)}_{stamp}"
        root.mkdir(parents=True, exist_ok=True)
        return root

    def _execute_scan(self, job_id: str, request: ScanRequest) -> None:
        with self._lock:
            record = self._jobs[job_id]
            record.status = "RUNNING"
            record.started_at_utc = datetime.now(timezone.utc).isoformat()
        try:
            root = self._make_output_dir(request)
            with self._lock:
                record.output_root = str(root)
                record.output_dir = public_path(root)
            manifest = {"job_id": job_id, "model": request.model, "symbols": request.symbols,
                        "timeframes": request.timeframes, "analysis_candles": request.analysis_candles,
                        "chart_candles": request.chart_candles, "top": request.top,
                        "started_at_utc": record.started_at_utc,
                        "universe_policy": "fixed TOP_150_USDT in strategies/personal_full_run/legacy_run.py"}
            (root / "manifest.json").write_text(json.dumps(_plain(manifest), ensure_ascii=False, indent=2), encoding="utf-8")
            rows: list[dict[str, Any]] = []
            for symbol in request.symbols or []:
                for timeframe in request.timeframes or []:
                    item_dir = root / _legacy._slug(request.model) / _legacy._slug(symbol) / _legacy._slug(timeframe)
                    item_dir.mkdir(parents=True, exist_ok=True)
                    row = _legacy.run_one(request.model, symbol, timeframe, item_dir,
                                          request.analysis_candles, request.chart_candles)
                    report = row.pop("report", None)
                    if report is not None:
                        (item_dir / "result.json").write_text(json.dumps(_plain(report), ensure_ascii=False, indent=2), encoding="utf-8")
                    rows.append(row)
                    with self._lock:
                        record.items_attempted = len(rows)
                        record.successful_items = sum(1 for x in rows if x.get("ok"))
                        record.failed_items = len(rows) - record.successful_items
                    if request.stop_on_error and not row.get("ok"):
                        break
                if request.stop_on_error and rows and not rows[-1].get("ok"):
                    break
            ranked = sorted((x for x in rows if x.get("ok")), key=lambda x: x.get("score", -1), reverse=True)
            top = ranked[:request.top]
            _legacy._write_csv(root / "all_results.csv", sorted(rows, key=lambda x: x.get("score", -1), reverse=True))
            _legacy._write_csv(root / "top_10_signals.csv", top)
            (root / "top_10_signals.json").write_text(json.dumps(_plain(top), ensure_ascii=False, indent=2), encoding="utf-8")
            manifest.update({"finished_at_utc": datetime.now(timezone.utc).isoformat(), "items_attempted": len(rows),
                             "successful_items": sum(1 for x in rows if x.get("ok")),
                             "failed_items": sum(1 for x in rows if not x.get("ok")), "top_results": top})
            (root / "manifest.json").write_text(json.dumps(_plain(manifest), ensure_ascii=False, indent=2), encoding="utf-8")
            with self._lock:
                record.status = "COMPLETED" if any(x.get("ok") for x in rows) else "FAILED"
                record.finished_at_utc = datetime.now(timezone.utc).isoformat()
                record.items_attempted = len(rows)
                record.successful_items = sum(1 for x in rows if x.get("ok"))
                record.failed_items = len(rows) - record.successful_items
                record.top_signals = _plain(top)
                if record.status == "FAILED":
                    record.error = "All scan items failed"
        except Exception as exc:
            LOG.exception("personal_full_run job %s failed", job_id)
            with self._lock:
                record.status = "FAILED"
                record.finished_at_utc = datetime.now(timezone.utc).isoformat()
                # Public error stays generic; the full message/traceback live
                # in non-field attributes that asdict()/public() never see.
                record.error = f"{type(exc).__name__}: scan failed"
                record.__dict__["_error_detail"] = f"{type(exc).__name__}: {exc}"
                record.__dict__["_traceback"] = traceback.format_exc(limit=6)


# Helpers deliberately kept small and public enough for API adapters.
def model_catalog(service: PersonalFullRunService) -> list[dict[str, Any]]:
    return [{"name": name, "timeframes": list(timeframes)} for name, timeframes in service.available_models.items()]
