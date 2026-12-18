from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field

from signalo.api.auth import install_token_auth
from signalo.api.errors import INVALID_INPUT, INVALID_PATH, sanitized_http_error
from signalo.paths import PathContainmentError, resolve_read_path, resolve_write_path

from .engine import PredictionEngine, PredictionRequest

app = FastAPI(title="NewPredictor", version="1.0.0")
install_token_auth(app)
_engine = PredictionEngine()
_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="newpredictor")


class PredictRequest(BaseModel):
    symbol: str = "BTCUSDT"
    timeframe: str = "1h"
    analysis_type: str = "combined"
    candle_count: int = Field(1000, ge=1, le=20_000)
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
    data = request.model_dump()
    try:
        if data.get("raw_csv"):
            data["raw_csv"] = str(resolve_read_path(data["raw_csv"]))
        if data.get("output_dir"):
            data["output_dir"] = str(resolve_write_path(data["output_dir"]))
    except PathContainmentError as exc:
        raise sanitized_http_error(exc, context="market predictor input path", status_code=422,
                                   detail={"status": "NO_TRADE", "error": INVALID_PATH}) from exc
    try:
        payload = PredictionRequest(**data)
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(_executor, _engine.predict, payload)
    except Exception as exc:
        raise sanitized_http_error(exc, context="market predictor", status_code=422,
                                   detail={"status": "NO_TRADE", "error": INVALID_INPUT}) from exc
