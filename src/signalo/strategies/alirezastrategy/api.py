from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, Field

from signalo.api.auth import install_token_auth
from signalo.api.errors import INVALID_INPUT, INVALID_PATH, sanitized_http_error
from signalo.paths import PathContainmentError, default_output_dir, resolve_read_path, resolve_write_path

from .core import StrategyRequest, StrategyService

app = FastAPI(title="Alireza Fibonacci Order Block Strategy", version="1.0.0")
install_token_auth(app)
_service = StrategyService()
_executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="strategy-alireza")


class AnalyzeRequest(BaseModel):
    symbol: str = "BTCUSDT"
    timeframe: str = "1h"
    candle_count: int = Field(1000, ge=1, le=20_000)
    market_type: str = "crypto"
    raw_csv: str | None = None
    use_ml: bool = True
    use_news: bool = True
    capital: float = Field(0.0, ge=0)
    value_per_point: float | None = Field(None, gt=0)
    strategy_config: dict[str, Any] | None = None
    higher_timeframe: str | None = None
    chart_path: str | None = None
    forecast_candles: int = Field(30, ge=1, le=200)
    # Exactly the newest 70 candles are rendered by default.
    chart_candles: int = Field(70, ge=15, le=300)
    save_data: bool = True
    save_chart: bool = True
    output_dir: str | None = None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "strategy_alireza", "mode": "strategy_first_paper_analysis"}


@app.post("/strategy/analyze")
async def analyze(request: AnalyzeRequest) -> dict[str, Any]:
    data = request.model_dump()
    try:
        data["output_dir"] = str(resolve_write_path(data.get("output_dir") or default_output_dir("alirezastrategy")))
        if data.get("raw_csv"):
            data["raw_csv"] = str(resolve_read_path(data["raw_csv"]))
        if data.get("chart_path"):
            data["chart_path"] = str(resolve_write_path(data["chart_path"]))
    except PathContainmentError as exc:
        raise sanitized_http_error(exc, context="alireza input path", status_code=422,
                                   detail={"status": "WARNING", "error": INVALID_PATH}) from exc
    try:
        payload = StrategyRequest(**data)
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(_executor, _service.analyze, payload)
    except Exception as exc:
        raise sanitized_http_error(exc, context="alireza analyze", status_code=422,
                                   detail={"status": "WARNING", "error": INVALID_INPUT}) from exc
