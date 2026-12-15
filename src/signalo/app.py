from __future__ import annotations
from typing import Optional
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from signalo.cli import run_prediction
from signalo.paths import PathContainmentError, default_output_dir, resolve_read_path, resolve_write_path
try:
    from signalo.api.fastapi_trading import router as trading_router
except Exception:
    trading_router = None
try:
    from signalo.api.fasttest_api import router as fasttest_router
except Exception:
    fasttest_router = None

app=FastAPI(title="Market Forecast API",version="2.1")
class ForecastRequest(BaseModel):
    market:str="crypto"; symbol:str="BTCUSDT"; timeframe:str="4h"; analysis:str=""; method:str=""; candles:int=Field(5000,ge=100,le=20000); session:str="utc"; futures:bool=False; raw_csv:Optional[str]=None; output_dir:Optional[str]=None; include_llm:bool=False; llm:bool=False
@app.get("/health")
def health(): return {"status":"ok"}
@app.post("/predict")
def predict(req:ForecastRequest):
    data=req.model_dump()
    try:
        data["output_dir"]=str(resolve_write_path(data.get("output_dir") or default_output_dir("predict")))
        if data.get("raw_csv"): data["raw_csv"]=str(resolve_read_path(data["raw_csv"]))
    except PathContainmentError as exc: raise HTTPException(status_code=422,detail=str(exc)) from exc
    try: return run_prediction(**data)
    except Exception as exc: raise HTTPException(status_code=400,detail=str(exc))

if trading_router is not None:
    app.include_router(trading_router)
if fasttest_router is not None:
    app.include_router(fasttest_router)
