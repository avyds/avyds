from pathlib import Path
from threading import Lock
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from signalo.api.auth import require_api_token
from signalo.api.errors import INVALID_PATH, sanitized_http_error
from signalo.paths import PathContainmentError, default_output_dir, resolve_write_path

# Defence in depth: signalo.app also installs the token middleware, but the
# router keeps its own guard so it stays protected wherever it is mounted (#3).
router = APIRouter(prefix="/fasttest", tags=["fasttest-final"], dependencies=[Depends(require_api_token)])
_state = {"status": "IDLE", "last_result": None, "error": None}
_lock = Lock()

class FastTestRunRequest(BaseModel):
    asset: str = "LOCAL_DATA"
    timeframe: str = "1h"
    strategy: str = ""
    max_rows: int = Field(default=2000, ge=1, le=20_000)
    simulations: int = Field(default=1000, ge=0, le=10_000)
    output_dir: str | None = None

@router.get("/status")
def status():
    with _lock:
        return dict(_state)

@router.post("/run")
def run_fasttest(req: FastTestRunRequest):
    try:
        output_dir = str(resolve_write_path(req.output_dir or default_output_dir("fasttest")))
    except PathContainmentError as exc:
        raise sanitized_http_error(exc, context="fasttest output path", status_code=422, detail=INVALID_PATH) from exc
    try:
        from signalo.runners.fasttest_final import argparse, run
        args = argparse.Namespace(
            fresh=False, resume=True, quiet=True, verbose=False, market="crypto",
            market_mode="MANUAL", asset=req.asset, strategy=req.strategy,
            timeframe=req.timeframe, top=10, max_assets=1, max_rows=req.max_rows,
            output_dir=output_dir, train_window=120, test_window=30,
            step=30, simulations=req.simulations,
        )
        with _lock:
            _state.update(status="RUNNING", error=None)
        result = run(args)
        with _lock:
            _state.update(status="COMPLETED", last_result=result, error=None)
        return {"status": "COMPLETED", "run_id": result["run_id"], "summary": result["summary"]}
    except Exception as exc:
        # The public status/error fields stay generic; the full exception is
        # logged server-side by sanitized_http_error (#37).
        with _lock:
            _state.update(status="FAILED", error=f"{type(exc).__name__}: fasttest run failed")
        raise sanitized_http_error(exc, context="fasttest run", status_code=500) from exc
