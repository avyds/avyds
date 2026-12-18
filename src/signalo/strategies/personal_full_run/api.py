"""FastAPI adapter for the PersonalFullRunService.

Run from the project root:
  uvicorn signalo.strategies.personal_full_run.api:app --host 127.0.0.1 --port 8000
"""
from __future__ import annotations

import threading
import uuid
from collections import OrderedDict
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, ConfigDict

from signalo.core.chart_artifacts import resolve_png_chart
from signalo.core.public import public_path
from signalo.api.auth import install_token_auth
from signalo.api.errors import INVALID_PATH, input_error, sanitized_http_error
from signalo.paths import PathContainmentError, resolve_write_path
from .core import PersonalFullRunService, ScanRequest, model_catalog

app = FastAPI(
    title="Crypto Personal Full Run API",
    version="1.1.0",
    description="Read-only strategy scanning and ranked signal discovery with PNG chart artifacts. No order execution.",
)
install_token_auth(app)
service = PersonalFullRunService()
_single_chart_lock = threading.RLock()
_single_chart_artifacts: OrderedDict[str, tuple[str, str]] = OrderedDict()
_MAX_SINGLE_CHART_ARTIFACTS = 512


class ScanRequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model: str
    symbols: list[str] | None = Field(default=None, max_length=1000)
    timeframes: list[str] | None = Field(default=None, max_length=100)
    limit: int = Field(default=100, ge=1, le=100)
    analysis_candles: int = Field(default=500, ge=80, le=20_000)
    chart_candles: int = Field(default=70, ge=15, le=300)
    top: int = Field(default=10, ge=1, le=100)
    output_dir: str | None = None
    stop_on_error: bool = False


class FindSignalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model: str
    symbol: str = Field(min_length=2, max_length=30)
    timeframe: str = Field(min_length=2, max_length=10)
    analysis_candles: int = Field(default=500, ge=80, le=20_000)
    chart_candles: int = Field(default=70, ge=15, le=300)
    output_dir: str | None = None


def _contained_output_dir(value: str | None) -> str | None:
    """Resolve a client output_dir under OUTPUTS_DIR, or None to keep the service default."""
    if not value:
        return None
    try:
        return str(resolve_write_path(value))
    except PathContainmentError as exc:
        raise sanitized_http_error(exc, context="scan output path", status_code=422, detail=INVALID_PATH) from exc


def _decorate_signals(signals: list[dict[str, Any]], output_dir: str | None, job_id: str) -> list[dict[str, Any]]:
    decorated: list[dict[str, Any]] = []
    for rank, original in enumerate(signals, 1):
        row = dict(original)
        path = resolve_png_chart(row.get("chart_path"), output_dir)
        row["chart_status"] = "available" if path else "missing"
        row["chart_url"] = f"/scans/{job_id}/top-signals/{rank}/chart" if path else None
        decorated.append(row)
    return decorated


def _public_job(job: Any) -> dict[str, Any]:
    data = job.public()
    data["top_signals"] = _decorate_signals(data.get("top_signals") or [], job.output_root, job.job_id)
    return data


def _register_single_chart(chart_path: str | None, output_dir: str | None) -> str | None:
    path = resolve_png_chart(chart_path, output_dir)
    if path is None or output_dir is None:
        return None
    chart_id = uuid.uuid4().hex
    with _single_chart_lock:
        _single_chart_artifacts[chart_id] = (str(path), str(Path(output_dir).resolve()))
        while len(_single_chart_artifacts) > _MAX_SINGLE_CHART_ARTIFACTS:
            _single_chart_artifacts.popitem(last=False)
    return chart_id


@app.get("/health", tags=["system"])
def health() -> dict[str, Any]:
    return {"status": "ok", "service": "personal_full_run", "order_execution": False}


@app.get("/models", tags=["catalog"])
def models() -> dict[str, Any]:
    return {"models": model_catalog(service), "universe_size": len(service.universe)}


@app.post("/scans", status_code=status.HTTP_202_ACCEPTED, tags=["scans"])
def start_scan(body: ScanRequestBody) -> dict[str, Any]:
    data = body.model_dump()
    data["output_dir"] = _contained_output_dir(data.get("output_dir"))
    try:
        record = service.start_scan(ScanRequest(**data))
        return {"job": _public_job(record)}
    except ValueError as exc:
        raise input_error(exc, context="scan request", status_code=422) from exc


@app.get("/scans/{job_id}", tags=["scans"])
def scan_status(job_id: str) -> dict[str, Any]:
    record = service.get_job(job_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Scan job not found")
    return {"job": _public_job(record)}


@app.get("/scans/{job_id}/top-signals", tags=["scans"])
def top_signals(job_id: str) -> dict[str, Any]:
    record = service.get_job(job_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Scan job not found")
    return {"job_id": job_id, "status": record.status,
            "signals": _decorate_signals(record.top_signals, record.output_root, job_id),
            "output_dir": record.output_dir}


@app.get("/scans/{job_id}/top-signals/{rank}/chart", tags=["charts"])
def top_signal_chart(job_id: str, rank: int) -> FileResponse:
    record = service.get_job(job_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Scan job not found")
    if rank < 1 or rank > len(record.top_signals):
        raise HTTPException(status_code=404, detail="Signal rank not found")
    row = record.top_signals[rank - 1]
    path = resolve_png_chart(row.get("chart_path"), record.output_root)
    if path is None:
        raise HTTPException(status_code=404, detail="PNG chart is not available for this signal")
    return FileResponse(path, media_type="image/png")


@app.delete("/scans/{job_id}", tags=["scans"])
def cancel_scan(job_id: str) -> dict[str, Any]:
    if not service.cancel(job_id):
        raise HTTPException(status_code=409, detail="Job cannot be cancelled; it may be running or already finished")
    record = service.get_job(job_id)
    return {"job": _public_job(record) if record else {"job_id": job_id, "status": "CANCELLED"}}


@app.post("/signals/find", tags=["signals"])
def find_signal(body: FindSignalRequest) -> dict[str, Any]:
    data = body.model_dump()
    data["output_dir"] = _contained_output_dir(data.get("output_dir"))
    try:
        result = service.find_signal(**data)
        chart_id = _register_single_chart(result.get("chart_path"), result.get("output_dir"))
        result["chart_status"] = "available" if chart_id else "missing"
        result["chart_url"] = f"/charts/{chart_id}" if chart_id else None
        result["output_dir"] = public_path(result.get("output_dir"))
        return {"result": result}
    except ValueError as exc:
        raise input_error(exc, context="find signal request", status_code=422) from exc
    except Exception as exc:
        raise sanitized_http_error(exc, context="find signal", status_code=502, detail="signal analysis failed") from exc


@app.get("/charts/{chart_id}", tags=["charts"])
def single_signal_chart(chart_id: str) -> FileResponse:
    with _single_chart_lock:
        artifact = _single_chart_artifacts.get(chart_id)
    if artifact is None:
        raise HTTPException(status_code=404, detail="PNG chart not found or expired")
    chart_path, output_dir = artifact
    path = resolve_png_chart(chart_path, output_dir)
    if path is None:
        raise HTTPException(status_code=404, detail="PNG chart is no longer available")
    return FileResponse(path, media_type="image/png")
