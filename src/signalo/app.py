from __future__ import annotations
from typing import Optional
from fastapi import FastAPI
from pydantic import BaseModel, Field
from signalo.api.auth import install_token_auth
from signalo.api.errors import INVALID_PATH, sanitized_http_error
from signalo.cli import run_prediction
from signalo.paths import PathContainmentError, default_output_dir, resolve_read_path, resolve_write_path


class ForecastRequest(BaseModel):
    market:str="crypto"; symbol:str="BTCUSDT"; timeframe:str="4h"; analysis:str=""; method:str=""; candles:int=Field(5000,ge=100,le=20000); session:str="utc"; futures:bool=False; raw_csv:Optional[str]=None; output_dir:Optional[str]=None; include_llm:bool=False; llm:bool=False


def create_app() -> FastAPI:
    app = FastAPI(title="Market Forecast API", version="2.1")
    install_token_auth(app)

    @app.get("/health")
    def health(): return {"status":"ok"}

    @app.post("/predict")
    def predict(req:ForecastRequest):
        data=req.model_dump()
        try:
            data["output_dir"]=str(resolve_write_path(data.get("output_dir") or default_output_dir("predict")))
            if data.get("raw_csv"): data["raw_csv"]=str(resolve_read_path(data["raw_csv"]))
        except PathContainmentError as exc:
            raise sanitized_http_error(exc, context="predict path", status_code=422, detail=INVALID_PATH) from exc
        try:
            return run_prediction(**data)
        except Exception as exc:
            raise sanitized_http_error(exc, context="predict", status_code=400, detail="prediction failed") from exc

    # Router imports are intentionally unguarded (#37): a broken router must
    # abort startup loudly instead of silently serving a partial API. Both
    # routers are required; there is no optional router to hide here.
    from signalo.api.fastapi_trading import router as trading_router
    app.include_router(trading_router)
    from signalo.api.fasttest_api import router as fasttest_router
    app.include_router(fasttest_router)
    return app


app = create_app()
