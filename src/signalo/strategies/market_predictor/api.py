from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from .engine import PredictionEngine, PredictionRequest

app = FastAPI(title="NewPredictor", version="1.0.0")
_engine = PredictionEngine()
_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="newpredictor")


class PredictRequest(BaseModel):
    symbol: str = "BTCUSDT"
    timeframe: str = "1h"
    analysis_type: str = "combined"
    candle_count: int = Field(1000, ge=1)
    market_type: str = "crypto"
    raw_csv: str | None = None
    futures: bool = False
    risk_profile: str = "medium"
    capital: float = Field(0.0, ge=0)
    output_dir: str | None = None


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "service": "NewPredictor", "mode": "paper_analysis_only"}


@app.post("/predict")
async def predict(request: PredictRequest) -> dict[str, Any]:
    try:
        payload = PredictionRequest(**request.model_dump())
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(_executor, _engine.predict, payload)
    except Exception as exc:
        raise HTTPException(status_code=422, detail={"status": "NO_TRADE", "error": str(exc)}) from exc
