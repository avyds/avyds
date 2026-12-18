"""FastAPI adapter for FastSignalFinderService.

Run from the project root with:
  uvicorn signalo.strategies.fast_signal_finder.api:app --host 127.0.0.1 --port 8001
"""
from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from signalo.core.chart_artifacts import resolve_png_chart
from signalo.api.auth import install_token_auth
from signalo.api.errors import INVALID_PATH, input_error, sanitized_http_error
from signalo.paths import PathContainmentError, resolve_write_path
from .core import FastScanRequest, FastSignalFinderService

app = FastAPI(
    title="Crypto Fast Signal Finder API",
    version="1.1.0",
    description="Read-only market-ranked strategy scan with PNG chart artifacts. No order execution.",
)
install_token_auth(app)
service = FastSignalFinderService()


class FastScanRequestBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model: str
    analysis_candles: int = Field(default=500, ge=80, le=20_000)
    chart_candles: int = Field(default=70, ge=15, le=300)
    output_dir: str | None = None


def _decorate_signals(signals: list[dict[str, Any]], output_dir: str | None, job_id: str) -> list[dict[str, Any]]:
    decorated: list[dict[str, Any]] = []
    for index, original in enumerate(signals, 1):
        row = dict(original)
        rank = int(row.get("signal_rank") or index)
        path = resolve_png_chart(row.get("chart_path"), output_dir)
        row["chart_status"] = "available" if path else "missing"
        row["chart_url"] = f"/scans/{job_id}/signals/{rank}/chart" if path else None
        decorated.append(row)
    return decorated


@app.get("/health", tags=["system"])
def health() -> dict[str, Any]:
    return {"status": "ok", "service": "fast_signal_finder", "order_execution": False}


@app.get("/models", tags=["catalog"])
def models() -> dict[str, Any]:
    return {"models": [{"name": name, "timeframes": list(timeframes)}
                        for name, timeframes in service.available_models.items()],
            "max_signals": 3,
            "ranking_sources": ["most_volatile_24h", "most_traded_24h"]}


@app.post("/scans", status_code=status.HTTP_202_ACCEPTED, tags=["scans"])
def start_scan(body: FastScanRequestBody) -> dict[str, Any]:
    data = body.model_dump()
    if data.get("output_dir"):
        try:
            data["output_dir"] = str(resolve_write_path(data["output_dir"]))
        except PathContainmentError as exc:
            raise sanitized_http_error(exc, context="fast scan output path", status_code=422, detail=INVALID_PATH) from exc
    try:
        job = service.start_scan(FastScanRequest(**data))
        return {"job": job.public()}
    except ValueError as exc:
        raise input_error(exc, context="fast scan request", status_code=422) from exc


@app.get("/scans/{job_id}", tags=["scans"])
def scan_status(job_id: str) -> dict[str, Any]:
    job = service.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Scan job not found")
    data = job.public()
    data["signals"] = _decorate_signals(data.get("signals") or [], job.output_root, job_id)
    return {"job": data}


@app.get("/scans/{job_id}/signals", tags=["scans"])
def scan_signals(job_id: str) -> dict[str, Any]:
    job = service.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Scan job not found")
    return {"job_id": job_id, "status": job.status, "signals_found": job.signals_found,
            "signals": _decorate_signals(job.signals, job.output_root, job_id),
            "items_attempted": job.items_attempted,
            "duration_seconds": job.duration_seconds,
            "average_attempt_seconds": job.average_attempt_seconds,
            "actionability_counts": job.actionability_counts,
            "stop_reason": job.stop_reason,
            "parallel_timeframes_per_symbol": job.parallel_timeframes_per_symbol,
            "parallel_timeframe_overhang": job.parallel_timeframe_overhang,
            "output_dir": job.output_dir, "error": job.error}


@app.get("/scans/{job_id}/signals/{signal_rank}/chart", tags=["charts"])
def signal_chart(job_id: str, signal_rank: int) -> FileResponse:
    job = service.get_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Scan job not found")
    if signal_rank < 1 or signal_rank > len(job.signals):
        raise HTTPException(status_code=404, detail="Signal rank not found")
    row = job.signals[signal_rank - 1]
    path = resolve_png_chart(row.get("chart_path"), job.output_root)
    if path is None:
        raise HTTPException(status_code=404, detail="PNG chart is not available for this signal")
    return FileResponse(path, media_type="image/png")


@app.delete("/scans/{job_id}", tags=["scans"])
def cancel_scan(job_id: str) -> dict[str, Any]:
    if not service.cancel(job_id):
        raise HTTPException(status_code=409, detail="Job cannot be cancelled; it may be running or already finished")
    job = service.get_job(job_id)
    return {"job": job.public() if job else {"job_id": job_id, "status": "CANCELLED"}}
