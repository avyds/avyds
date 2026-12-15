from pathlib import Path
from threading import Lock
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/fasttest", tags=["fasttest-final"])
_state = {"status": "IDLE", "last_result": None, "error": None}
_lock = Lock()

class FastTestRunRequest(BaseModel):
    asset: str = "LOCAL_DATA"
    timeframe: str = "1h"
    strategy: str = ""
    max_rows: int = 2000
    simulations: int = 1000
    output_dir: str = "data/outputs"

@router.get("/status")
def status():
    with _lock:
        return dict(_state)

@router.post("/run")
def run_fasttest(req: FastTestRunRequest):
    try:
        from signalo.runners.fasttest_final import argparse, run
        args = argparse.Namespace(
            fresh=False, resume=True, quiet=True, verbose=False, market="crypto",
            market_mode="MANUAL", asset=req.asset, strategy=req.strategy,
            timeframe=req.timeframe, top=10, max_assets=1, max_rows=req.max_rows,
            output_dir=req.output_dir, train_window=120, test_window=30,
            step=30, simulations=req.simulations,
        )
        with _lock:
            _state.update(status="RUNNING", error=None)
        result = run(args)
        with _lock:
            _state.update(status="COMPLETED", last_result=result, error=None)
        return {"status": "COMPLETED", "run_id": result["run_id"], "summary": result["summary"]}
    except Exception as exc:
        with _lock:
            _state.update(status="FAILED", error=str(exc))
        raise HTTPException(status_code=500, detail=str(exc))
